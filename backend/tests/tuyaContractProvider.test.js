'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { randomInt, randomUUID, randomBytes } = require('node:crypto');
const { createTuyaContractProvider } = require('../src/modules/booking/access/tuyaContractProvider');
const { createLifecycle } = require('../src/modules/booking/access/accessLifecycle');

function fixture(t, overrides = {}) {
  const old = process.env.NODE_ENV;
  process.env.NODE_ENV = 'test';
  t.after(() => {
    if (old === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = old;
  });
  const q = { device:'mock:lock', deviceId:'fixture01', productId:'synthetic', category:'fixture',
    protocol:'wifi', digits:7, capacity:1, custom:true, scheduled:true, confirmation:true,
    revocable:true, events:true, leadingZero:true, ...overrides };
  let now = 1800000000000;
  const clock = () => now;
  const code = '0' + randomInt(100000, 1000000);
  const b = { id:'mock:booking', pod_id:'mock:pod', tuya_device_id:q.device,
    booking_type:'SOLO', is_organizer:true, status:'CONFIRMED', payment_status:'COMPLETED',
    start_time:now, end_time:now+60000, passcode_valid_from:now, passcode_valid_until:now+60000,
    passcode_status:'ACTIVE', access_passcode:code };
  const req = { booking:b.id, device:q.device, generation:1, operationKey:randomUUID(),
    start:b.start_time, end:b.end_time, code };
  const flags = {online:true, phase:1, delivery:1};
  const calls = [];
  const root = '/v1.0/devices/fixture01/door-lock';
  const ok = result => ({success:true,result,t:now});
  const transport = {
    kind:'fixture',
    seal(value) {
      flags.preserved = value === code;
      return randomBytes(16).toString('hex');
    },
    async request({method,path,body,signal}) {
      calls.push(method+' '+path);
      if (flags.authFailure) throw Error('sensitive diagnostic');
      if (path==='/v1.1/iot-03/devices/fixture01' && method==='GET') {
        return ok({id:q.deviceId, product_id:'synthetic',category:'fixture',online:flags.online});
      }
      if (path===root+'/password-ticket' && method==='POST') {
        return ok({ticket_id:randomUUID(),ticket_key:randomBytes(16).toString('hex'),expire_time:360});
      }
      if (path===root+'/temp-password' && method==='POST') {
        flags.sealed = body.password_type==='ticket' && body.password!==code && !!body.ticket_id &&
          /^[a-f0-9]{32}$/.test(body.password) && body.type===0;
        flags.ref = {id:42,name:body.name,effective_time:body.effective_time,invalid_time:body.invalid_time};
        if (flags.timeout) return new Promise(resolve => signal.addEventListener('abort',()=>resolve(ok({id:42}))));
        return ok({id:42});
      }
      if (path===root+'/temp-password/42' && method==='GET') {
        return ok({...flags.ref,phase:flags.phase,delivery_status:flags.delivery});
      }
      if (path===root+'/temp-passwords/42' && method==='DELETE') {
        if (flags.lostDelete) throw Error('sensitive diagnostic');
        return ok(true);
      }
      if (path.startsWith(root+'/open-logs?') && method==='GET') {
        return ok({total:2,logs:[42,43].map(value=>({status:[{code:'unlock_temporary',value}],
          update_time:now/1000, nick_name:'private', user_id:'private'}))});
      }
      throw Error('unexpected route');
    },
  };
  const options = {isolated:true, transport, qualification:q, clock, timeoutMs:40};
  const provider = createTuyaContractProvider(options);
  return { options, provider, b, flags, req, calls, set:value=>{now=value;},
    make:()=>createLifecycle({provider,booking:b,clock}), installed:()=>Object.assign(flags,{phase:2,delivery:2}) };
}

test('disabled by default and in production, no unlock or Mock fallback', t=>{
  const {options, provider} = fixture(t);
  assert.throws(()=>createTuyaContractProvider(), /DISABLED/);
  assert.throws(()=>createTuyaContractProvider({...options,isolated:false}), /DISABLED/);
  assert.throws(()=>provider.getCapabilities('mock:lock'), /UNQUALIFIED/);
  assert.equal(provider.unlock,undefined);
  process.env.NODE_ENV='production';
  assert.throws(()=>createTuyaContractProvider(options), /DISABLED/);
});

test('identity, scheduling, confirmation, capacity and length are explicit gates', async t=>{
  for (const q of [{productId:'other'},{scheduled:false},{confirmation:false},{capacity:0},{digits:6},{protocol:'unknown'}]) {
    const {provider} = fixture(t,q);
    await assert.rejects(provider.discover(), /UNQUALIFIED/);
  }
  const {provider,req,calls} = fixture(t,{leadingZero:false});
  await provider.discover();
  assert.equal((await provider.createTemporaryPasscode(req)).state,'REJECTED');
  assert.equal((await provider.createTemporaryPasscode({...req,code:req.code.slice(1)})).state,'REJECTED');
  assert.equal(calls.length,1);
});

test('ticket boundary, exact status correlation, authorized shared reveal and expiry',async t=>{
  const f=fixture(t);
  Object.assign(f.b,{booking_type:'SHARED',participant_status:'PAID',viewer_payment_status:'SUCCESS'});
  await f.provider.discover();
  const life=f.make();
  f.set(f.req.start-1000);
  assert.equal((await life.advance(f.b)).state,'PROVISIONING');
  assert.ok(f.flags.sealed && f.flags.preserved);
  assert.equal((await life.advance(f.b)).state,'PROVISIONING');
  f.installed();
  assert.equal((await life.advance(f.b)).state,'PROVISIONED');
  assert.equal(life.mayReveal(f.b),false);
  f.set(f.req.start);
  assert.ok(life.mayReveal(f.b));
  assert.equal(life.mayReveal({...f.b,participant_status:'PENDING'}),false);
  assert.equal(life.mayReveal({...f.b,status:'CANCELLED'}),false);
  f.set(f.req.end);
  assert.equal(life.mayReveal(f.b),false);
});

test('offline and authentication failure cannot confirm installation or leak transport diagnostics', async t=>{
  const {provider,flags,req,calls} = fixture(t);
  flags.online=false;
  await provider.discover();
  assert.equal((await provider.createTemporaryPasscode(req)).state,'NOT_SENT');
  flags.authFailure=true;
  await assert.rejects(provider.discover(), {message:'TUYA_TRANSPORT_UNVERIFIED'});
  assert.ok(calls.every(call=>call.startsWith('GET ')));
});

test('concurrent duplicate and uncertain POST never repeat creation or guess an ID',async t=>{
  const {provider,flags,req,calls}=fixture(t);
  await provider.discover();
  flags.timeout=true;
  const replies=await Promise.all([provider.createTemporaryPasscode(req),provider.createTemporaryPasscode(req)]);
  assert.ok(replies.every(r=>r.state==='UNKNOWN'));
  assert.equal((await provider.getProvisioningStatus(req)).state,'UNKNOWN');
  assert.equal((await provider.createTemporaryPasscode({...req,operationKey:randomUUID()})).state,'UNKNOWN');
  assert.equal(calls.filter(c=>c.endsWith('/temp-password')).length,1);
});

test('late install after cancellation is revoked on the pinned device, DELETE alone is insufficient',async t=>{
  const f=fixture(t);
  await f.provider.discover();
  const life=f.make();
  await life.advance(f.b);
  life.cancel();
  f.installed();
  const moved={...f.b,tuya_device_id:'mock:other'};
  assert.equal((await life.advance(moved)).state,'REVOCATION_PENDING');
  assert.equal(life.mayReveal(f.b),false);
  assert.equal((await life.advance(moved)).state,'REVOKING');
  f.flags.phase=3;
  assert.equal((await life.advance(moved)).state,'REVOKING');
  f.flags.phase=0;
  assert.equal((await life.advance(moved)).state,'REVOKED');
  assert.equal(f.calls.filter(c=>c.startsWith('DELETE ')).length,1);
});

test('lost deletion response reconciles by GET only, original operation stays bound',async t=>{
  const {provider,flags,req,calls,installed}=fixture(t);
  await provider.discover();
  await provider.createTemporaryPasscode(req);
  installed();
  const revoke={...req,operationKey:randomUUID()};
  flags.lostDelete=true;
  assert.equal((await provider.revokeTemporaryPasscode(revoke)).state,'UNKNOWN');
  assert.equal((await provider.revokeTemporaryPasscode(revoke)).state,'UNKNOWN');
  assert.equal((await provider.getRevocationStatus(revoke)).state,'UNKNOWN');
  flags.phase=0;
  assert.equal((await provider.getRevocationStatus(revoke)).state,'REVOKED');
  assert.equal(calls.filter(c=>c.startsWith('DELETE ')).length,1);
});

test('mismatched evidence, full device and other credentials never produce false attribution',async t=>{
  const {provider,req,flags,installed}=fixture(t);
  await provider.discover();
  await provider.createTemporaryPasscode(req);
  installed();
  flags.delivery=5;
  assert.equal((await provider.getProvisioningStatus(req)).state,'UNKNOWN');
  installed();
  await assert.rejects(provider.getProvisioningStatus({...req,device:'mock:other'}), /UNQUALIFIED/);
  assert.deepEqual(await provider.getAccessEvents(req),[
    {source:'TUYA_CONTRACT',booking:req.booking,at:req.start,method:'TEMPORARY'},
  ]);
  flags.ref.name='mismatch';
  assert.equal((await provider.getProvisioningStatus(req)).state,'UNKNOWN');
  await assert.rejects(provider.getAccessEvents(req), /EVENTS_UNAVAILABLE/);
});

test('whole seconds and expiry are enforced before any write',async t=>{
  const {provider,req,calls,set}=fixture(t);
  await provider.discover();
  assert.equal((await provider.createTemporaryPasscode({...req,start:req.start+1})).state,'REJECTED');
  set(req.end);
  assert.equal((await provider.createTemporaryPasscode(req)).state,'EXPIRED');
  assert.equal(calls.length,1);
});

test('Zigbee uses six digits and a different deleted phase from Wi-Fi',async t=>{
  const {provider,req,flags,installed}=fixture(t,{protocol:'zigbee',digits:6});
  await provider.discover();
  const six={...req,code:req.code.slice(0,6)};
  assert.equal((await provider.createTemporaryPasscode(six)).state,'PROVISIONING');
  installed();
  assert.equal((await provider.getProvisioningStatus(six)).state,'PROVISIONED');
  const revoke={...six,operationKey:randomUUID()};
  assert.equal((await provider.revokeTemporaryPasscode(revoke)).state,'REVOKING');
  flags.phase=0;
  assert.equal((await provider.getRevocationStatus(revoke)).state,'UNKNOWN');
  flags.phase=4;
  assert.equal((await provider.getRevocationStatus(revoke)).state,'REVOKED');
});
