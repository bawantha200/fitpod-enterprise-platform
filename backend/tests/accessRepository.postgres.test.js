'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync, readdirSync } = require('node:fs');
const path = require('node:path');
const { randomUUID, randomBytes, randomInt } = require('node:crypto');
const { startFixtureDatabase, pgBin } = require('./fixtures/staffSessionPostgres');
const access = require('../src/modules/booking/access/accessRepository');
const { createProvider } = require('../src/modules/booking/access/smartLockProvider');
const { createLifecycle } = require('../src/modules/booking/access/accessLifecycle');
const { encryptPasscode, hashPasscode } = require('../src/modules/booking/access/passcodeCrypto');

const read = file => readFileSync(path.resolve(__dirname, file), 'utf8');
const folder = '../database/proposals/access/';
const scripts = readdirSync(path.resolve(__dirname, folder)).filter(x => x.endsWith('.sql')).sort();
const one = async (db, sql, args) => (await db.query(sql, args)).rows[0];
const table = 'fitpod_access.booking_access_provisions';
const events = 'fitpod_access.booking_access_events';

test('access migration and restricted workflow on a fresh loopback cluster', { skip: !pgBin }, async t => {
  process.env.NODE_ENV = 'test';
  process.env.FITPOD_ACCESS_MOCK_ENABLED = 'true';
  process.env.ACCESS_PASSCODE_ENCRYPTION_KEY = randomBytes(32).toString('hex');
  const db = await startFixtureDatabase(t, { initialize: async pool => {
    await pool.query(read('fixtures/accessBaseline.sql'));
    await pool.query(read('../migrations/20261223_05_booking_confirmation.sql'));
  } });
  const install = n => db.query(read(folder + scripts[n-1]));
  assert.equal(scripts.length, 8);
  const customer = randomUUID();
  await db.query('INSERT INTO customer_profiles(id) VALUES($1)', [customer]);
  const role = async name => {
    const client = await db.connect();
    await client.query('SET ROLE ' + name);
    assert.equal((await one(client,'SELECT current_user')).current_user, name);
    return client;
  };
  const booking = await role('fitpod_booking_v4');
  let worker, second;
  async function seed(historical = false, rollback = false) {
    const id = randomUUID(), pod = randomUUID(), device = 'mock:' + pod;
    const code = String(randomInt(100000,1000000));
    const encrypted = encryptPasscode(code);
    await db.query('INSERT INTO pods(id,tuya_device_id) VALUES($1,$2)', [pod,device]);
    await db.query(`INSERT INTO bookings(id,customer_id,pod_id,booking_type,status,payment_status,total_amount,start_time,end_time)
      VALUES($1,$2,$3,'SOLO',$4,'COMPLETED',1250.50,now()-interval '2 hours',
       now()+CASE WHEN $5 THEN interval '-1 hour' ELSE interval '1 hour' END)`,
    [id,customer,pod,historical?'COMPLETED':'CONFIRMED',historical]);
    await booking.query('BEGIN');
    try {
      await booking.query(`INSERT INTO payments(booking_id,customer_id,payment_type,amount,payment_gateway,status,paid_at)
        VALUES($1,$2,'BOOKING',1250.50,$3,'SUCCESS',now())`,[id,customer,historical?'PAYHERE':'WALLET']);
      await booking.query(`INSERT INTO booking_passcodes(booking_id,passcode_hash,passcode_ciphertext,passcode_iv,passcode_auth_tag,
        valid_from,valid_until,status) SELECT id,$2,$3,$4,$5,start_time,end_time,$6 FROM bookings WHERE id=$1`,
      [id,hashPasscode(code),encrypted.ciphertext,encrypted.iv,encrypted.authTag,historical?'EXPIRED':'ACTIVE']);
      let pid;
      if (!historical) {
        pid = await access.enqueue(booking,id);
        assert.equal(await access.enqueue(booking,id),pid);
      }
      await booking.query(rollback?'ROLLBACK':'COMMIT');
      return { id,pid,pod,device,code };
    } catch(e) { await booking.query('ROLLBACK'); throw e; }
  }

  try {
    const old = await seed(true);
    // Reuse the checked-in retirement projection with the consolidated payment names.
    const rule = read('fixtures/paymentRetirement.sql')
      .replace('p.cafe_cancelled_at','p.cancelled_at').replace('p.topup_request_key','p.request_key')
      .replace(/OR p\.topup_cancelled_at IS NOT NULL/,'');
    const projection = rule.slice(rule.indexOf('SELECT b.id, encode'),rule.indexOf(') cohort'));
    // Match the retirement function's UTC/ISO rendering, independent of the test pool's zone.
    const fingerprint = async () => {
      const reader = await db.connect();
      try {
        await reader.query("SET TIME ZONE 'UTC'; SET DateStyle TO ISO,YMD");
        return await one(reader,projection);
      } finally { reader.release(true); }
    };
    const baseline = await fingerprint();
    assert.equal(baseline.id,old.id);
    await db.query(rule.replace('__COHORT__', "'" + baseline.fingerprint + "'"));
    const checkHistory = async () => {
      assert.deepEqual(await fingerprint(),baseline);
      assert.equal((await one(db,'SELECT public.m026_retired_ids() AS id')).id,old.id);
      assert.equal((await one(db,'SELECT count(*) FROM access_logs')).count,'0');
    };
    await checkHistory();
    await t.test('install, repeat read-only checks and preserve cohort',async () => {
      for(let n=1;n<=7;n++) await install(n);
      await install(1); await install(7);
      await checkHistory();
      await assert.rejects(access.enqueue(booking,old.id),/historical/);
      await assert.rejects(db.query('UPDATE booking_passcodes SET created_at=now()'),{code:'23514'});
      await assert.rejects(db.query('DELETE FROM booking_passcodes'),{code:'23514'});
      await assert.rejects(db.query('TRUNCATE booking_passcodes,'+table+','+events),{code:'23514'});
    });
    if (!(await one(db,"SELECT to_regclass('fitpod_access.booking_access_events') AS installed")).installed) return;
    worker=await role('fitpod_access_worker');
    second=await role('fitpod_access_worker');
    const state = id => one(db,`SELECT provider_state,desired_state,operation_key,device_reference FROM ${table} WHERE id=$1`,[id]);
    const due = pid => db.query(`UPDATE ${table} SET next_attempt_at=now()-interval '1 second' WHERE id=$1`,[pid]);
    await t.test('restricted direct and financial operations denied',async () => {
      for(const sql of ['UPDATE wallets SET balance=0','INSERT INTO wallet_transactions DEFAULT VALUES',
        'UPDATE bookings SET status=\'CONFIRMED\'','UPDATE payments SET status=\'SUCCESS\'',
        'INSERT INTO booking_payment_refunds DEFAULT VALUES','INSERT INTO booking_configuration_revisions DEFAULT VALUES',
        'UPDATE pods SET tuya_device_id=NULL','SELECT phone FROM customer_profiles','SELECT * FROM booking_passcodes',
        'UPDATE booking_passcodes SET status=\'REVOKED\'','SELECT * FROM access_logs',
        'SELECT * FROM '+table,'DELETE FROM '+events,'SELECT fitpod_access.enqueue(gen_random_uuid())']) {
        await assert.rejects(worker.query(sql),{code:'42501'});
      }
      await assert.rejects(access.claim(booking),{code:'42501'});
      await assert.rejects(booking.query('SELECT passcode_hash FROM booking_passcodes'),{code:'42501'});
      for(const name of ['fitpod_cafe_runtime','fitpod_shared_runtime','fitpod_booking_publisher']) {
        const client=await role(name);
        try { await assert.rejects(access.claim(client),{code:'42501'}); }
        finally { client.release(true); }
      }
    });
    await t.test('transaction rollback removes payment, pass, intent and event together',async () => {
      const r=await seed(false,true);
      for(const relation of ['payments','booking_passcodes',table,events]) {
        assert.equal((await one(db,'SELECT count(*) FROM '+relation+' WHERE booking_id=$1',[r.id])).count,'0');
      }
    });

    await t.test('concurrent claim skips locked job; lease recovery reconciles, stale token denied',async () => {
      const r=await seed();
      assert.equal(await access.enqueue(booking,r.id),r.pid);
      await assert.rejects(db.query(`INSERT INTO ${table}(booking_id,generation,device_reference)
        VALUES($1,2,$2)`,[r.id,r.device]),{code:'23505'});
      await worker.query('BEGIN');
      const first=await access.claim(worker);
      try { assert.equal(await access.claim(second),null); } finally { await worker.query('COMMIT'); }
      assert.equal(first.task,'create');
      assert.ok(await access.credential(worker,first));
      await db.query(`UPDATE ${table} SET lease_until=now()-interval '1 second' WHERE id=$1`,[r.pid]);
      const retry=await access.claim(second);
      assert.equal(retry.task,'check_create');
      assert.equal(retry.operationKey,first.operationKey);
      assert.equal(await access.credential(worker,first),null);
      assert.equal(await access.credential(second,retry),null);
      await assert.rejects(access.finish(worker,first,'PROVISIONED'),/Stale/);
      assert.equal(await access.finish(second,retry,'NOT_SENT'),'CREATE_UNKNOWN');
      await due(r.pid);
      const check=await access.claim(worker);
      assert.equal(check.task,'check_create');
      await access.cancel(booking,r.id);
      assert.equal((await state(r.pid)).operation_key,first.operationKey);
      assert.equal(await access.finish(worker,check,'PROVISIONED'),'REVOCATION_PENDING');
      const revoke=await access.claim(second);
      assert.notEqual(revoke.operationKey,first.operationKey);
      assert.equal(await access.finish(second,revoke,'UNKNOWN'),'REVOKE_UNKNOWN');
      await due(r.pid);
      const again=await access.claim(worker);
      assert.equal(again.operationKey,revoke.operationKey);
      assert.equal(again.task,'check_revoke');
      assert.equal(await access.finish(worker,again,'REVOKED'),'REVOKED');
    });

    const provider=createProvider({provider:'mock',isolated:true,clock:Date.now,
      capabilities:{digits:6,numeric:true,scheduled:true,revocable:true,confirmation:true}});
    const step=()=>access.runMockStep(worker,provider);
    await t.test('mock encrypted submission, reconciliation, keypad deduplication and device reassignment',async () => {
      const r=await seed();
      provider.failNext('after');
      assert.equal(await step(),'CREATE_UNKNOWN');
      await due(r.pid);
      assert.equal(await step(),'PROVISIONED');
      const mirrorProvider = createProvider({provider:'mock',isolated:true,clock:()=>10,
        capabilities:{digits:6,numeric:true,scheduled:true,revocable:true,confirmation:true}});
      const evidence = {id:'mock:'+r.id,booking_type:'SOLO',is_organizer:true,pod_id:'mock:'+r.pod,
        status:'CONFIRMED',payment_status:'COMPLETED',passcode_status:'ACTIVE',access_passcode:r.code,
        start_time:0,end_time:20,passcode_valid_from:0,passcode_valid_until:20,tuya_device_id:r.device};
      const mirror = createLifecycle({booking:evidence,provider:mirrorProvider,clock:()=>10});
      assert.equal((await mirror.advance(evidence)).state,(await state(r.pid)).provider_state);
      assert.equal(mirror.mayReveal(evidence),true);
      const ev=provider.keypad({booking:'mock:'+r.id,device:r.device,code:r.code,eventId:'mock:sample'});
      assert.equal(ev.granted,true);
      assert.equal(await access.recordMockEvent(worker,r.pid,r.id,ev),true);
      assert.equal(await access.recordMockEvent(worker,r.pid,r.id,ev),false);
      await assert.rejects(worker.query("SELECT fitpod_access.mock_event($1,$2,'mock:other',true,now())",
        [r.pid,old.id]),{code:'23503'});
      assert.equal((await one(db,`SELECT actor_customer_id FROM ${events} WHERE event_source='MOCK'`)).actor_customer_id,null);
      await db.query("UPDATE pods SET tuya_device_id='mock:replacement' WHERE id=$1",[r.pod]);
      provider.failNext('reject');
      assert.equal(await step(),'REVOKE_FAILED');
      assert.equal((await state(r.pid)).device_reference,r.device);
      await due(r.pid);
      provider.failNext('after');
      assert.equal(await step(),'REVOKE_UNKNOWN');
      await due(r.pid);
      assert.equal(await step(),'REVOKED');
      mirror.cancel();
      assert.equal((await mirror.advance(evidence)).state,(await state(r.pid)).provider_state);
      assert.equal(mirror.mayReveal(evidence),false);
    });
    await t.test('late result after eligibility loss requires revocation, never reactivation',async () => {
      const r=await seed();
      const job=await access.claim(worker);
      await booking.query("UPDATE booking_passcodes SET status='EXPIRED' WHERE booking_id=$1",[r.id]);
      assert.equal(await access.credential(worker,job),null);
      assert.equal(await access.finish(worker,job,'PROVISIONED'),'REVOCATION_PENDING');
      const remove=await access.claim(worker);
      assert.equal(remove.task,'revoke');
      assert.equal(await access.finish(worker,remove,'REVOKED'),'REVOKED');
      await assert.rejects(access.finish(worker,job,'PROVISIONED'),/Stale/);
    });
    await t.test('expired local pass stops a claim and cancelled in-flight job cannot recover credentials',async () => {
      const r=await seed();
      await booking.query("UPDATE booking_passcodes SET status='EXPIRED' WHERE booking_id=$1",[r.id]);
      assert.equal(await access.claim(worker),null);
      assert.equal((await state(r.pid)).provider_state,'NOT_INSTALLED');
      const c=await seed();
      const job=await access.claim(worker);
      await access.cancel(booking,c.id);
      assert.equal(await access.credential(worker,job),null);
      assert.equal(await access.finish(worker,job,'NOT_SENT'),'NOT_INSTALLED');
    });
    await t.test('disable blocks new work, permits outstanding removals and preserves fingerprints and events',async () => {
      const r=await seed();
      assert.equal(await step(),'PROVISIONED');
      const queued=await seed();
      await install(8);
      assert.equal((await state(queued.pid)).provider_state,'NOT_INSTALLED');
      assert.equal((await state(r.pid)).provider_state,'REVOCATION_PENDING');
      await assert.rejects(access.enqueue(booking,r.id),{code:'42501'});
      await access.cancel(booking,r.id);
      assert.equal(await step(),'REVOKED');
      const before=await one(db,'SELECT count(*) FROM '+events);
      assert.ok(Number(before.count)>0);
      await install(8); await install(8);
      await assert.rejects(access.claim(worker),{code:'42501'});
      assert.deepEqual(await one(db,'SELECT count(*) FROM '+events),before);
      await checkHistory();
    });
  } finally {
    for(const client of [booking,worker,second]) client?.release(true);
  }
});
