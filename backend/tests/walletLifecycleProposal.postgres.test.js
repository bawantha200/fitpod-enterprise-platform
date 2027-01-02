'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { pgBin, startFixtureDatabase } = require('./fixtures/staffSessionPostgres');
const { provisionCustomer } = require('../src/modules/customer-identity/services/customerProvisioning');

const read = path => readFileSync(join(__dirname, path), 'utf8');
const proposal = name => read('../database/proposals/wallet/' + name + '.sql');

test('Wallet expansion and recovery on a disposable cluster', {skip: !pgBin}, async t => {
  const pool = await startFixtureDatabase(t, { initialize: async () => {} });
  const db = await pool.connect();
  const query = (text, params) => db.query(text, params);
  const one = async (text, params) => (await query(text, params)).rows[0];
  const status = async () => (await one('SELECT status FROM wallets WHERE id=$1',[wallet])).status;
  const fingerprint = () => one(`SELECT
    (SELECT jsonb_agg(to_jsonb(w)-'status' ORDER BY id) FROM wallets w) original,
    (SELECT jsonb_agg(to_jsonb(w) ORDER BY to_jsonb(w)) FROM wallet_transactions w) ledger,
    (SELECT jsonb_agg(to_jsonb(p) ORDER BY id) FROM payments p) financial,
    (SELECT jsonb_agg(to_jsonb(v) ORDER BY order_id) FROM cafe_order_finance v) finance,
    (SELECT count(*) FROM pg_index WHERE indrelid='wallets'::regclass) indexes`);
  const wallet = randomUUID(), payment = randomUUID(), order = randomUUID();
  try {
    const baseline = read('fixtures/cafeNeonBaseline.sql');
    await query(baseline.replace(/CREATE TABLE wallets\([^;]+;/, `CREATE TABLE wallets(
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),customer_id uuid NOT NULL UNIQUE REFERENCES customer_profiles,
      balance numeric(12,2) NOT NULL DEFAULT 0 CHECK(balance>=0),
      created_at timestamptz NOT NULL DEFAULT now(),updated_at timestamptz NOT NULL DEFAULT now());`));
    await query(`
      ALTER TABLE users ALTER id SET DEFAULT gen_random_uuid(), ADD password_hash text, ADD user_type text,
        ADD account_status text, ADD deleted_at timestamptz, ADD email_verification_status text;
      ALTER TABLE customer_profiles ALTER id SET DEFAULT gen_random_uuid(), ADD height numeric, ADD weight numeric;
      ALTER TABLE cafe_orders ADD checkout_key uuid;
      ALTER TABLE payments ADD cancelled_at timestamptz, ADD request_key uuid;
      CREATE TABLE audit_logs(id uuid PRIMARY KEY, staff_id uuid REFERENCES staff_profiles ON DELETE SET NULL,
        action varchar(20) NOT NULL CHECK(action IN ('LOGIN','CREATE','UPDATE','DELETE')),
        target_entity varchar(100),details text,created_at timestamptz NOT NULL DEFAULT now());
      CREATE ROLE fitpod_shared_runtime;
      CREATE ROLE fitpod_booking_v4;
      CREATE ROLE fitpod_cafe_runtime;
      CREATE ROLE fitpod_cafe_ledger;
      GRANT SELECT, INSERT(customer_id,balance) ON wallets TO fitpod_shared_runtime,fitpod_booking_v4,fitpod_cafe_ledger;
      GRANT UPDATE(balance,updated_at) ON wallets TO fitpod_booking_v4,fitpod_cafe_ledger;
      GRANT SELECT ON payments,wallet_transactions TO fitpod_booking_v4;
      GRANT INSERT(booking_id,customer_id,payment_type,amount,payment_gateway,merchant_order_id,status,paid_at,request_key)
        ON payments TO fitpod_booking_v4;
      GRANT INSERT ON wallet_transactions TO fitpod_booking_v4;
      GRANT SELECT,INSERT ON users,customer_profiles TO fitpod_shared_runtime;
      GRANT SELECT ON payments,cafe_orders,wallet_transactions TO fitpod_cafe_ledger;
      GRANT UPDATE(cancelled_at) ON payments TO fitpod_cafe_ledger;
      GRANT UPDATE(status) ON cafe_orders TO fitpod_cafe_ledger;
      GRANT INSERT(wallet_id,payment_id,amount,transaction_type,reference_id,description)
        ON wallet_transactions TO fitpod_cafe_ledger;`);
    const cafe = read('../migrations/20261227_cafe_payments.sql');
    const views = cafe.slice(cafe.indexOf('CREATE VIEW public.cafe_checkout_payments'),cafe.indexOf('CREATE FUNCTION public.cafe_wallet_entry'));
    await query(views.replace('paid_at,cafe_cancelled_at','paid_at,cancelled_at AS cafe_cancelled_at'));
    await query(cafe.slice(cafe.indexOf('CREATE FUNCTION public.cafe_wallet_entry'),cafe.indexOf('$wallet$;')+9));
    await query(`ALTER FUNCTION cafe_wallet_entry(uuid,boolean) OWNER TO fitpod_cafe_ledger;
      ALTER FUNCTION cafe_wallet_entry(uuid,boolean) SECURITY DEFINER;
      REVOKE ALL ON FUNCTION cafe_wallet_entry(uuid,boolean) FROM PUBLIC;
      GRANT EXECUTE ON FUNCTION cafe_wallet_entry(uuid,boolean) TO fitpod_cafe_runtime`);
    await query('INSERT INTO wallets(id,customer_id,balance) SELECT $1,id,100.25 FROM customer_profiles',[wallet]);
    await query("INSERT INTO wallet_transactions(wallet_id,amount,transaction_type) VALUES ($1,100.25,'TOPUP')",[wallet]);
    await query(`INSERT INTO cafe_orders(id,customer_id,total_amount,order_type,status,payment_method,checkout_key)
      SELECT $1,customer_id,10,'PRE_ORDER','PENDING','wallet',gen_random_uuid() FROM wallets`,[order]);
    await query(`INSERT INTO payments(id,customer_id,cafe_order_id,amount,payment_type,payment_gateway,status,merchant_order_id)
      SELECT $1,customer_id,$2,10,'CAFE_ORDER','WALLET','PENDING','CF-'||repeat('a',32) FROM wallets`,[payment,order]);
    const before = await fingerprint();
    await t.test('unmigrated fixture cannot satisfy the lifecycle readiness check', async () => {
      await assert.rejects(require('../src/modules/payments/services/walletLifecycle').ready(db),
        { code:'WALLET_POLICY_UNAVAILABLE' });
    });
    const expand = proposal('02_expand');
    await t.test('preflight and injected failure after ALTER roll back completely',async () => {
      await query(proposal('01_preflight'));
      await assert.rejects(query(expand.replace('COMMIT;', 'SELECT 1/0; COMMIT;')), {code:'22012'});
      await query('ROLLBACK');
      await query(proposal('01_preflight'));
      assert.deepEqual(await fingerprint(),before);
    });
    await query(expand);
    await t.test('original columns, payments, ledger, view and indexes preserved, rerun blocked',async () => {
      await query(proposal('03_verify'));
      assert.equal(await status(),'ACTIVE');
      assert.deepEqual(await fingerprint(),before);
      await assert.rejects(query(expand),/baseline/);
      await query('ROLLBACK');
      await query(proposal('04_rehearse_recovery'));
      assert.equal(await status(),'ACTIVE');
      assert.deepEqual(await fingerprint(),before);
    });
    await t.test('status constraints and restricted column permissions',async () => {
      for (const value of [null,'active','FROZEN','']) {
        await assert.rejects(query('UPDATE wallets SET status=$1',[value]),{code:value===null?'23502':'23514'});
      }
      for (const role of ['fitpod_shared_runtime','fitpod_booking_v4','fitpod_cafe_runtime','fitpod_cafe_ledger']) {
        await query('SET ROLE '+role);
        await assert.rejects(query("UPDATE wallets SET status='INACTIVE'"),{code:'42501'});
        await assert.rejects(query("INSERT INTO wallets(status) VALUES ('INACTIVE')"),{code:'42501'});
        await assert.rejects(query('INSERT INTO audit_logs DEFAULT VALUES'),{code:'42501'});
        await query('RESET ROLE');
      }
    });
    await t.test('actual registration helper defaults new wallets active',async () => {
      await query('BEGIN; SET LOCAL ROLE fitpod_shared_runtime');
      const {profile}=await provisionCustomer(db,{name:'Fixture',email:'synthetic@example.test',emailVerificationStatus:'verified'});
      assert.deepEqual(await one('SELECT balance,status FROM wallets WHERE customer_id=$1',[profile.id]),{balance:'0.00',status:'ACTIVE'});
      await query('ROLLBACK');
    });
    await t.test('restricted Booking debit and top-up upsert retain the same wallet and status',async () => {
      // Supply only the fixture client. Do not initialize any application database connections.
      const { recordBookingDebit } = require('../src/modules/payments/repositories/walletRepository');
      const bookingId = randomUUID();
      await query('BEGIN');
      await query('INSERT INTO bookings(id) VALUES ($1)',[bookingId]);
      await query('SET LOCAL ROLE fitpod_booking_v4');
      const {customer_id:customerId} = await one('SELECT customer_id FROM wallets WHERE id=$1 FOR UPDATE',[wallet]);
      const result = await recordBookingDebit(db,{walletId:wallet,customerId,bookingId,amount:'10.25',orderId:randomUUID()});
      assert.equal(result.walletBalance,90);
      const topup = read('../src/modules/payments/repositories/walletRepository.js')
        .match(/INSERT INTO wallets \(customer_id, balance\)[\s\S]*?RETURNING id/)[0];
      assert.equal((await one(topup,[customerId,'100'])).id,wallet);
      assert.deepEqual(await one('SELECT balance,status FROM wallets'),{balance:'190.00',status:'ACTIVE'});
      await query('ROLLBACK');
      assert.deepEqual(await fingerprint(),before);
    });
    await t.test('existing Café function posts debit and credit and rejects duplicates',async () => {
      await query('BEGIN; SET LOCAL ROLE fitpod_cafe_runtime');
      assert.ok((await one('SELECT cafe_wallet_entry($1,false) ok',[payment])).ok);
      await query('RESET ROLE');
      assert.equal((await one('SELECT balance FROM wallets')).balance,'90.25');
      await query("UPDATE payments SET status='SUCCESS',paid_at=now() WHERE id=$1",[payment]);
      await query("UPDATE cafe_orders SET status='CANCELLED' WHERE id=$1",[order]);
      await query('SET LOCAL ROLE fitpod_cafe_runtime');
      assert.ok((await one('SELECT cafe_wallet_entry($1,true) ok',[payment])).ok);
      await query('RESET ROLE');
      assert.equal((await one('SELECT balance FROM wallets')).balance,'100.25');
      assert.equal((await one('SELECT payment_status FROM cafe_order_finance WHERE order_id=$1',[order])).payment_status,'REFUNDED');
      await assert.rejects(query('SELECT cafe_wallet_entry($1,true)',[payment]),/duplicate/);
      await query('ROLLBACK');
      assert.deepEqual(await fingerprint(),before);
    });
    await t.test('audit feasibility only: conditional transition, replay and failed audit rollback',async () => {
      const actor=randomUUID(), correlation=randomUUID();
      await query('INSERT INTO staff_profiles(id) VALUES ($1)',[actor]);
      const attempt = next => query(`WITH prior AS (
        SELECT id,status FROM wallets WHERE id=$1 AND status<>$2 FOR UPDATE
      ), changed AS (
        UPDATE wallets w SET status=$2 FROM prior WHERE w.id=prior.id RETURNING w.id,prior.status AS previous,w.status
      ) INSERT INTO audit_logs(id,staff_id,action,target_entity,details)
        SELECT $3,$4,'UPDATE','wallet.status',jsonb_build_object('actor',$4::uuid,'wallet',id,
          'from',previous,'to',status,'reason','Review')::text FROM changed`,[wallet,next,correlation,actor]);
      assert.equal((await attempt('INACTIVE')).rowCount,1);
      assert.equal((await attempt('INACTIVE')).rowCount,0);
      await assert.rejects(attempt('ACTIVE'),{code:'23505'});
      assert.equal(await status(),'INACTIVE');
      assert.equal((await one('SELECT count(*) AS n FROM audit_logs')).n,'1');
      await assert.rejects(query(proposal('04_rehearse_recovery')),/verification failed/);
      await query('ROLLBACK');
      await query("UPDATE wallets SET status='ACTIVE'");
      await assert.rejects(query(proposal('04_rehearse_recovery')),/Retain lifecycle evidence/);
      await query('ROLLBACK');
      assert.deepEqual(await fingerprint(),before);
    });
    await require('./fixtures/walletEnforcement')(t, { pool, db, wallet, order, payment, proposal });
  } finally { db.release(true); }
});
