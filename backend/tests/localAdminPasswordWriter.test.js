'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {EventEmitter}=require('node:events');
const {randomUUID,createHash}=require('node:crypto');
const bcrypt=require('bcryptjs');
const {createLocalAdminPasswordWriterPool,createAdminWriterPool}=require('../src/shared/db/adminWriterPool');
const {createAdministratorSelfPassword}=require('../src/modules/staff/services/administratorSelfPassword');
const {TARGETS}=require('../src/config/sharedDatabaseTarget');
const url=role=>'postgresql://'+role+':fixture@'+TARGETS.production.host+'/fitpod_db?sslmode=verify-full&channel_binding=require';
const env={NODE_ENV:'development', ADMIN_SESSION_ORIGIN:'https://localhost:5173', DATABASE_URL:url('fitpod_shared_runtime'),
  FITPOD_ADMIN_PASSWORD_DATABASE_URL:url('fitpod_admin_password_runtime')};
test('local-only writer ignores hosted, test and LAN starts; rejects unsafe target or setup writer',()=>{
  const no=()=>assert.fail('Pool unexpectedly created');
  for(const [e,a] of [[{...env,NODE_ENV:'production'},['--local-development']],[env,[]],[env,['--local-development','--fitpod-lan']],[env,['--local-development','--fitpod-simple-lan']]])
    assert.equal(createLocalAdminPasswordWriterPool(e,a,no),null);
  assert.equal(createLocalAdminPasswordWriterPool({...env,FITPOD_SHARED_DATABASE_TARGET:'release-qualification',FITPOD_LOCAL_ADMIN:'true'},['--local-development'],no),null);
  for(const unsafe of [{...env,ADMIN_SESSION_ORIGIN:'https://example.invalid'},{...env,NODE_TLS_REJECT_UNAUTHORIZED:'0'},
    {...env,FITPOD_ADMIN_SETUP_DATABASE_URL:url('fitpod_admin_setup_runtime')},{...env,FITPOD_ADMIN_PASSWORD_DATABASE_URL:url('neondb_owner')}])
    assert.throws(()=>createLocalAdminPasswordWriterPool(unsafe,['--local-development'],no));
  assert.throws(()=>createAdminWriterPool({...env,FITPOD_ADMIN_SETUP_DATABASE_URL:url('fitpod_admin_setup_runtime'),FITPOD_ADMIN_SETUP_PRODUCTION_ENABLED:'true'},no));
});
test('writer checks the exact two protected routines on connection',async()=>{
  const pool=createLocalAdminPasswordWriterPool(env,['--local-development'],options=>Object.assign(new EventEmitter(),{options}));
  assert.equal(pool.options.max,2);
  assert.equal(pool.options.enableChannelBinding,true);
  const checked={connection:{stream:{authorized:true}},query:async(q,args)=>{
    assert.match(q,/rolconnlimit=2/);
    assert.deepEqual(args,[TARGETS.production.branch,'fitpod_admin_password_runtime',[
      'public.fitpod_admin_local_password_authorize(uuid,uuid,text,text)',
      'public.fitpod_admin_local_password_change(uuid,uuid,uuid,text)'],[
      'public.fitpod_admin_local_password_rotation_status()',
      'public.fitpod_admin_local_password_rotate(text,text)']]);
    return {rows:[{safe:true}]};
  }};
  await pool.options.onConnect(checked);
  await assert.rejects(pool.options.onConnect({...checked,query:async()=>({rows:[{safe:false}]})}));
  await assert.rejects(pool.options.onConnect({...checked,connection:{stream:{authorized:false}}}));
});
test('local password service sends only a bound digest and calls only two protected routines',async()=>{
  const actor=randomUUID(),sid=randomUUID(),proof=randomUUID();
  const old='Fixture-old-2027!',next='New!7pQ2';
  const oldHash=await bcrypt.hash(old,4);
  const calls=[];
  const service=createAdministratorSelfPassword({localPasswordOnly:true,
    pool:{query:async(q,args)=>{
      calls.push([q,args]);
      if(q.includes('to_regprocedure')) return {rows:[{enabled:true}]};
      if(q.includes('local_password_authorize')) return {rows:[{proof}]};
      if(q.includes('local_password_change')) return {rows:[{changed:true}]};
      assert.fail('Unexpected SQL');
    }},
    readPool:{query:async()=>({rows:[{verifier:oldHash}]})},limitPasswordWork:work=>work()});
  const body={currentPassword:old,newPassword:next,confirmation:next};
  await assert.rejects(service.change(actor,sid,{...body,target:randomUUID()}),{status:400});
  await assert.rejects(service.change(actor,sid,{...body,currentPassword:'wrong'}),{status:400});
  calls.length=0;
  await service.change(actor,sid,body);
  assert.equal(calls.length,3);
  assert.equal(calls[0][1][0],'public.fitpod_admin_local_password_change(uuid,uuid,uuid,text)');
  const replacement=calls[2][1][3];
  assert.deepEqual(calls[1][1],[actor,sid,oldHash,createHash('sha256').update(replacement).digest('hex')]);
  assert.deepEqual(calls[2][1].slice(0,3),[actor,sid,proof]);
  assert.equal(await bcrypt.compare(next,replacement),true);
  assert(!JSON.stringify(calls).includes(next));
});
