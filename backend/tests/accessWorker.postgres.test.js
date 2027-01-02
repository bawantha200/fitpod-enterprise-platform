'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync, readdirSync } = require('node:fs');
const path = require('node:path');
const { randomUUID, randomBytes, createHash } = require('node:crypto');
const { Pool } = require('pg');
const { startFixtureDatabase, pgBin } = require('./fixtures/staffSessionPostgres');
const { isolated } = require('../src/modules/booking/access/isolatedIntegration');
const { createWorker } = require('../src/modules/booking/access/accessWorker');

const read = name => readFileSync(path.resolve(__dirname, name), 'utf8');
const table = 'fitpod_access.booking_access_provisions';
const one = async (db, sql, args) => (await db.query(sql, args)).rows[0];

async function initialize(db) {
  await db.query(read('fixtures/accessBaseline.sql').replace(
    'CREATE TABLE booking_payment_refunds(id uuid PRIMARY KEY,booking_id uuid REFERENCES bookings);',
    read('../migrations/20261210_paid_booking_refunds.sql')));
  await db.query(`
    ALTER TABLE pods ADD name text DEFAULT 'Synthetic Pod';
    ALTER TABLE customer_profiles ADD user_id uuid UNIQUE;
    ALTER TABLE wallets ALTER id SET DEFAULT gen_random_uuid(), ADD UNIQUE(customer_id);
    ALTER TABLE wallet_transactions ALTER id SET DEFAULT gen_random_uuid(),
      ADD wallet_id uuid REFERENCES wallets, ADD payment_id uuid REFERENCES payments,
      ADD transaction_type text, ADD description text, ADD created_at timestamptz DEFAULT now();
    ALTER TABLE group_booking_workflows ADD phase text, ADD confirmed_by uuid;
    GRANT SELECT ON customer_profiles TO fitpod_booking_v4;
    GRANT SELECT,UPDATE(phase,confirmed_by) ON group_booking_workflows TO fitpod_booking_v4;
    CREATE TABLE simulated_captures(id text PRIMARY KEY, notification jsonb NOT NULL);`);
  await db.query(read('../migrations/20261223_05_booking_confirmation.sql'));
  await db.query(read('fixtures/paymentRetirement.sql')
    .replace('p.cafe_cancelled_at','p.cancelled_at').replace('p.topup_request_key','p.request_key')
    .replace('OR p.topup_cancelled_at IS NOT NULL','').replace('__COHORT__','SELECT NULL::text WHERE false'));
  const dir = path.resolve(__dirname, '../database/proposals/access');
  for (const file of readdirSync(dir).sort().filter(f => /^20270101_0[1-7]_.*\.sql$/.test(f))) {
    await db.query(read(path.join(dir, file)));
  }
}

test('isolated settlement and restricted access worker', { skip: !pgBin }, async t => {
  const db = await startFixtureDatabase(t, { initialize });
  const port = db.options.port;
  const password = randomBytes(32).toString('hex');
  const bookingPassword = randomBytes(32).toString('hex');
  await db.query("ALTER ROLE fitpod_access_worker LOGIN PASSWORD '" + password + "'");
  await db.query("ALTER ROLE fitpod_booking_v4 LOGIN PASSWORD '" + bookingPassword + "'");
  const booking = new Pool({ host:'127.0.0.1', port, database:'postgres', user:'fitpod_booking_v4',
    password:bookingPassword, ssl:false });
  Object.assign(process.env, { NODE_ENV:'test', FITPOD_ACCESS_MOCK_ENABLED:'true',
    FITPOD_LOCAL_PAUSE_JOBS:'false', DATABASE_URL:'postgresql://127.0.0.1:1/isolated',
    PAYHERE_MERCHANT_ID:'1234567', PAYHERE_WEB_MERCHANT_SECRET:randomUUID(),
    PAYHERE_MERCHANT_SECRET:randomUUID(), ACCESS_PASSCODE_ENCRYPTION_KEY:randomBytes(32).toString('hex') });
  t.mock.method(require('../src/shared/db/bookingPools'), 'getBookingPool', () => booking);
  const { payBookingWithWallet } = require('../src/modules/booking/repositories/bookingRepository');
  const { cancelPaidBooking } = require('../src/modules/booking/services/paidBookingCancellationService');
  const { processNotification } = require('../src/modules/booking/services/bookingPayhereService');
  const { commitGroupPayments } = require('../src/modules/booking/repositories/groupWalletWorkflowRepository');
  const alerts = [];
  const options = { port, password, interval:100, report:event => alerts.push(event),
    mock:{ clock:Date.now, relockMs:100, capabilities:{ digits:6,numeric:true,scheduled:true,revocable:true,confirmation:true } } };
  const worker = createWorker(options);
  const handlers = require('../src/modules/booking/access/demoAccess').createAccess(
    require('../src/modules/booking/repositories/bookingRepository'));
  async function access(b, action='read', user=b.userId) {
    const res={set(k,v){assert.match(v,/no-store/);},status(n){this.code=n;return this;},json(body){return body.data||this.code;}};
    return handlers[action]({user:{id:user},params:{bookingId:b.bookingId}},res);
  }
  const activate = b => db.query("UPDATE bookings SET start_time=now()-interval '1 minute' WHERE id=$1",[b.bookingId]);
  async function customer() {
    const id = randomUUID();
    await db.query('INSERT INTO customer_profiles(id,user_id) VALUES($1,$1)',[id]);
    await db.query('INSERT INTO wallets(customer_id,balance) VALUES($1,500)',[id]);
    return id;
  }
  async function seed(type='SOLO') {
    const userId = await customer(), bookingId = randomUUID(), pod = randomUUID();
    await db.query("INSERT INTO pods VALUES($1::uuid,'mock:'||$1::uuid::text)",[pod]);
    await db.query(`INSERT INTO bookings(id,customer_id,pod_id,booking_type,status,total_amount,start_time,end_time,hold_expires_at)
      VALUES($1,$2,$3,$4,'PENDING',100,now()+interval '1 hour',now()+interval '2 hours',now()+interval '5 minutes')`,
      [bookingId,userId,pod,type]);
    return { bookingId,userId,pod };
  }
  const state = id => one(db,'SELECT provider_state,operation_key,desired_state FROM '+table+' WHERE booking_id=$1',[id]);
  const due = id => db.query('UPDATE '+table+' SET next_attempt_at=now() WHERE booking_id=$1',[id]);
  const cancel = b => cancelPaidBooking(b.bookingId,b.userId,{ mode:'ISOLATED_DEVELOPMENT',executor:booking });
  const mapping = (b, valid) => db.query('UPDATE pods SET tuya_device_id=$1 WHERE id=$2',[valid?'mock:'+b.pod:null,b.pod]);
  try {
    await t.test('off by default and production rejected', async () => {
      const b = await seed();
      await payBookingWithWallet(b);
      assert.equal(await state(b.bookingId),undefined);
      process.env.NODE_ENV='production';
      try { assert.throws(()=>createWorker(options),/DISABLED/); }
      finally { process.env.NODE_ENV='test'; }
    });
    await isolated(port, async () => {
      await t.test('Wallet rollback, pause, unknown create, cancellation and late revocation', async () => {
        const b = await seed();
        await mapping(b,false);
        await assert.rejects(payBookingWithWallet(b),/null value|constraint|Ineligible/);
        assert.equal((await one(db,'SELECT balance FROM wallets WHERE customer_id=$1',[b.userId])).balance,'500');
        await mapping(b,true);
        await payBookingWithWallet(b);
        process.env.FITPOD_LOCAL_PAUSE_JOBS='true';
        assert.equal(await worker.runOnce(),'PAUSED');
        process.env.FITPOD_LOCAL_PAUSE_JOBS='false';
        worker.provider.failNext('after');
        assert.equal(await worker.runOnce(),'CREATE_UNKNOWN');
        const before = await state(b.bookingId);
        await db.query('REVOKE EXECUTE ON FUNCTION fitpod_access.cancel(uuid) FROM fitpod_booking_v4');
        try {
          await assert.rejects(cancel(b),{code:'42501'});
          assert.equal((await one(db,'SELECT status FROM bookings WHERE id=$1',[b.bookingId])).status,'CONFIRMED');
          assert.equal((await db.query('SELECT id FROM booking_payment_refunds WHERE booking_id=$1',[b.bookingId])).rowCount,0);
        } finally {
          await db.query('GRANT EXECUTE ON FUNCTION fitpod_access.cancel(uuid) TO fitpod_booking_v4');
        }
        await cancel(b);
        await cancel(b);
        assert.equal((await state(b.bookingId)).operation_key,before.operation_key);
        assert.equal((await one(db,'SELECT status FROM booking_passcodes WHERE booking_id=$1',[b.bookingId])).status,'REVOKED');
        assert.equal((await db.query('SELECT id FROM booking_payment_refunds WHERE booking_id=$1',[b.bookingId])).rowCount,1);
        await mapping(b,false);
        assert.equal(await worker.runOnce(),'REVOCATION_PENDING');
        assert.equal(await worker.runOnce(),'REVOKED');
      });
      await t.test('independent synthetic capture survives rollback and signed replay settles once', async () => {
        const b = await seed(), id='BW-'+randomUUID().replaceAll('-','');
        await db.query(`INSERT INTO payments(booking_id,customer_id,payment_type,amount,payment_gateway,merchant_order_id)
          VALUES($1,$2,'BOOKING',100,'PAYHERE',$3)`,[b.bookingId,b.userId,id]);
        const md5 = s => createHash('md5').update(s).digest('hex').toUpperCase();
        const body = { merchant_id:process.env.PAYHERE_MERCHANT_ID,order_id:id,payment_id:randomUUID(),
          payhere_amount:'100.00',payhere_currency:'LKR',status_code:'2' };
        body.md5sig=md5(body.merchant_id+id+'100.00LKR2'+md5(process.env.PAYHERE_WEB_MERCHANT_SECRET));
        await db.query('INSERT INTO simulated_captures VALUES($1,$2)',[id,body]);
        const replay = async () => {
          const captured = (await one(db, 'SELECT notification FROM simulated_captures WHERE id=$1', [id])).notification;
          return processNotification(captured, { lookup: async () => ({
            order_id: id, payment_id: body.payment_id, amount: '100.00', currency: 'LKR', status: 'RECEIVED',
          }) });
        };
        await mapping(b,false);
        await assert.rejects(replay(),/null value|constraint|Ineligible/);
        assert.equal(await state(b.bookingId),undefined);
        await assert.rejects(payBookingWithWallet(b),/verified/);
        await mapping(b,true);
        assert.equal((await replay()).outcome,'paid');
        assert.equal((await replay()).outcome,'already_processed');
        assert.equal((await db.query("SELECT id FROM payments WHERE booking_id=$1 AND status='SUCCESS' AND gateway_transaction_id=$2",[b.bookingId,body.payment_id])).rowCount,1);
        assert.equal(await worker.runOnce(),'PROVISIONED');
      });
      await t.test('mock access status, fresh disclosure, keypad, relock and cancellation',async ()=>{
        const b=await seed();
        await activate(b);
        assert.equal((await access(b)).state,'PAYMENT_PENDING');
        await payBookingWithWallet(b);
        assert.equal((await access(b)).state,'PREPARING');
        assert.equal(await access(b,'read',await customer()),403);
        worker.provider.failNext('after');
        assert.equal(await worker.runOnce(),'CREATE_UNKNOWN');
        assert.equal((await access(b)).state,'TEMPORARY_FAILURE');
        await due(b.bookingId);
        assert.equal(await worker.runOnce(),'PROVISIONED');
        const status=await access(b,'status');
        assert.equal(status.state,'ACTIVE');
        assert.equal(status.provider,'MOCK');
        assert.equal('passcode' in status,false);
        const web=await access(b), mobile=await access(b);
        assert.ok(/^\d{6}$/.test(web.passcode) && web.passcode===mobile.passcode);
        if (process.env.FITPOD_TEST_ACCESS_CLIENTS === 'true') {
          const verifyClients=require('../../customer-mobile/tests/helpers/isolatedPassClients');
          await verifyClients(b.bookingId,action=>access(b,action),code=>code===web.passcode);
        }
        assert.equal(await access(b,'request'),403);
        const device='mock:'+b.pod;
        const enter=()=>worker.provider.keypad({booking:'mock:'+b.bookingId,device,code:web.passcode,eventId:'mock:'+randomUUID()});
        assert.ok(enter().granted && !worker.provider.isLocked(device));
        await new Promise(resolve=>setTimeout(resolve,150));
        assert.ok(worker.provider.isLocked(device));
        await cancel(b);
        assert.equal((await access(b)).state,'CANCELLED');
        assert.equal((await access(b)).passcode,undefined);
        assert.equal(await worker.runOnce(),'REVOKED');
        assert.equal(enter().granted,false);
      });
      await t.test('separate timed expiration closes disclosure and keypad',async ()=>{
        const b=await seed();
        await activate(b);
        await db.query("UPDATE bookings SET end_time=now()+interval '2 seconds' WHERE id=$1",[b.bookingId]);
        await payBookingWithWallet(b);
        await worker.runOnce();
        const pass=await access(b);
        assert.equal(pass.state,'ACTIVE');
        await new Promise(resolve=>setTimeout(resolve,2050));
        assert.equal((await access(b)).state,'EXPIRED');
        assert.equal(worker.provider.keypad({booking:'mock:'+b.bookingId,device:'mock:'+b.pod,
          code:pass.passcode,eventId:'mock:'+randomUUID()}).granted,false);
        await worker.runOnce();
      });
      await t.test('group settlement issues one intent for two paid shares', async () => {
        const b = await seed('SHARED');
        await activate(b);
        const charges=[b.userId,await customer()].map(customerId=>({customerId,amountCents:5000,authorizedCents:5000}));
        const byCustomer=new Map();
        for (const {customerId} of charges) byCustomer.set(customerId,await one(db,
          "INSERT INTO booking_participants(booking_id,customer_id,status) VALUES($1,$2,'ACCEPTED') RETURNING id",[b.bookingId,customerId]));
        await db.query('INSERT INTO group_booking_workflows(booking_id) VALUES($1)',[b.bookingId]);
        const tx = await booking.connect();
        try {
          await tx.query('BEGIN');
          const row = await one(tx,'SELECT * FROM bookings WHERE id=$1 FOR UPDATE',[b.bookingId]);
          await commitGroupPayments(tx,{booking:row,charges,shares:charges,byCustomer,deadline:row.hold_expires_at});
          await tx.query('COMMIT');
        } catch (e) { await tx.query('ROLLBACK'); throw e; }
        finally { tx.release(); }
        assert.equal((await state(b.bookingId)).provider_state,'REQUESTED');
        assert.equal(await worker.runOnce(),'PROVISIONED');
        const other=charges[1].customerId;
        const first=await access(b),second=await access(b,'read',other);
        assert.ok(first.passcode && first.passcode===second.passcode);
        await db.query("UPDATE booking_participants SET status='ACCEPTED' WHERE customer_id=$1",[other]);
        assert.equal((await access(b,'read',other)).passcode,undefined);
        await mapping(b,false);
        assert.equal((await access(b)).state,'REVOKED');
        await worker.runOnce();
      });
      await t.test('partial funding cannot provision; timed poll observes pause and shutdown',async () => {
        const b=await seed();
        await db.query("UPDATE bookings SET payment_status='PARTIAL' WHERE id=$1",[b.bookingId]);
        await assert.rejects(payBookingWithWallet(b),/expired or is already paid/);
        assert.equal(await state(b.bookingId),undefined);
        const pending=await seed();
        await payBookingWithWallet(pending);
        const polling=createWorker(options);
        const wait = ms => new Promise(resolve=>setTimeout(resolve,ms));
        try {
          process.env.FITPOD_LOCAL_PAUSE_JOBS='true';
          polling.start();
          await wait(160);
          assert.equal((await state(pending.bookingId)).provider_state,'REQUESTED');
          process.env.FITPOD_LOCAL_PAUSE_JOBS='false';
          for(let i=0;i<50;i++){
            if ((await state(pending.bookingId)).provider_state==='PROVISIONED') break;
            await wait(100);
          }
          assert.equal((await state(pending.bookingId)).provider_state,'PROVISIONED');
        } finally {
          process.env.FITPOD_LOCAL_PAUSE_JOBS='false';
          await polling.stop();
        }
        assert.throws(()=>polling.runOnce(),/STOPPED/);
      });
      await t.test('restart without mock memory never resends uncertain create and escalates',async () => {
        const b=await seed();
        await activate(b);
        await payBookingWithWallet(b);
        worker.provider.failNext('after');
        assert.equal(await worker.runOnce(),'CREATE_UNKNOWN');
        await worker.stop();
        const replacement=createWorker(options);
        try {
          for(let i=1;i<=8;i++){
            await due(b.bookingId);
            assert.equal(await replacement.runOnce(),i===8?'REVIEW_REQUIRED':'CREATE_UNKNOWN');
          }
          assert.deepEqual(alerts,['REVIEW_REQUIRED']);
          assert.equal((await access(b)).state,'REVIEW_REQUIRED');
          assert.equal(await replacement.runOnce(),null);
        } finally { await replacement.stop(); }
      });
    });
  } finally { await worker.stop(); await booking.end(); }
});
