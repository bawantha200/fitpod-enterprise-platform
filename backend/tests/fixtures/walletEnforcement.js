'use strict';
const assert = require('node:assert/strict');
const { randomUUID, createHash, randomBytes } = require('node:crypto');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { setTimeout: pause } = require('node:timers/promises');

module.exports = async function qualify(t, {pool, db, wallet, proposal}) {
  const policy = require('../../src/modules/payments/services/walletLifecycle');
  const repo = require('../../src/modules/payments/repositories/walletRepository');
  const refund = require('../../src/modules/payments/repositories/paidBookingRefundRepository');
  const cafe = require('../../src/modules/cafe/repositories/cafePaymentRepository');
  const controller = require('../../src/modules/payments/controllers/walletController');
  const actor = randomUUID();
  const user = { id:actor, role:'SUPER_ADMIN' };
  const principal = { user, adminPermissions:new Set(['admin.portal.access','admin.portal.full_access','admin.wallets.update']) };
  const query = (sql,values) => db.query(sql,values);
  const first = async (sql,values) => (await query(sql,values)).rows[0];
  const getWallet = () => first('SELECT balance,status FROM wallets WHERE id=$1',[wallet]);
  const {owner,user_id:userId} = await first('SELECT id AS owner,user_id FROM customer_profiles');
  const booking = 'fitpod_booking_v4', operator = 'wallet_lab_operator', cafeRole='fitpod_cafe_runtime';
  const connect = async role => {
    const client = await pool.connect();
    await client.query('SET statement_timeout=8000');
    await client.query('SET ROLE '+role);
    const release = client.release;
    client.release = () => release(true);
    return client;
  };
  async function run(role, work) {
    const client = await connect(role);
    try { return await work(client); } finally { client.release(); }
  }
  async function tx(role, work) {
    return run(role,async c=>{
      await c.query('BEGIN');
      try {
        const value=await work(c);
        await c.query('COMMIT');
        return value;
      } catch(error) { await c.query('ROLLBACK'); throw error; }
    });
  }
  const as = role => (...args) => run(role,c=>c.query(...args));
  const runtime = {connect:()=>connect(booking),query:as(booking)};
  t.mock.method(require('../../src/shared/db/bookingPools'),'getBookingPool',()=>runtime);
  t.mock.method(require('../../src/shared/db/db'),'query',as('fitpod_shared_runtime'));
  const env = { FITPOD_WALLET_LIFECYCLE_TEST:'1', PAYHERE_MERCHANT_ID:'fixture', PUBLIC_BASE_URL:'https://example.invalid', PAYHERE_SANDBOX:'true',
    PAYHERE_WEB_MERCHANT_SECRET:randomBytes(32).toString('hex') };
  for(const [key,value] of Object.entries(env)) {
    const prior=process.env[key];
    t.after(()=>{ if(prior===undefined) delete process.env[key]; else process.env[key]=prior; });
    process.env[key]=value;
  }
  await t.test('isolated flag fails closed before enforcement installation',async()=>{
    await assert.rejects(policy.ready(db),{code:'WALLET_POLICY_UNAVAILABLE'});
  });
  await query(proposal('05_isolated_enforcement'));
  await query('INSERT INTO staff_profiles VALUES(gen_random_uuid(),$1)',[actor]);
  await query(`CREATE UNIQUE INDEX payments_customer_request ON payments(customer_id,request_key) WHERE request_key IS NOT NULL;
    CREATE TABLE booking_payment_refunds(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),booking_id uuid,
      original_payment_id uuid UNIQUE,customer_id uuid,wallet_transaction_id uuid UNIQUE,amount numeric,
      currency text,destination text,created_at timestamptz DEFAULT now());
    GRANT SELECT,INSERT,UPDATE(id) ON booking_payment_refunds TO fitpod_booking_v4;
    GRANT SELECT ON customer_profiles,bookings TO fitpod_booking_v4;
    GRANT UPDATE(id) ON bookings TO fitpod_booking_v4;
    GRANT UPDATE(status,paid_at,gateway_transaction_id) ON payments TO fitpod_booking_v4;
    GRANT SELECT ON payments,wallet_transactions TO fitpod_shared_runtime;
    GRANT SELECT(id,name,email) ON users TO fitpod_cafe_runtime;
    GRANT SELECT(id,user_id,phone) ON customer_profiles TO fitpod_cafe_runtime;
    GRANT SELECT ON cafe_orders,cafe_order_finance,cafe_items,cafe_categories,
      order_items,recipe_items,raw_materials,cafe_promotions,cafe_promotion_redemptions TO fitpod_cafe_runtime;
    GRANT UPDATE(updated_at) ON cafe_orders,cafe_promotion_redemptions TO fitpod_cafe_runtime;
    GRANT UPDATE(is_available) ON cafe_items TO fitpod_cafe_runtime;
    GRANT UPDATE(is_active) ON cafe_categories TO fitpod_cafe_runtime;
    GRANT UPDATE(current_quantity) ON raw_materials TO fitpod_cafe_runtime;
    GRANT UPDATE(redemption_state,redeemed_at,released_at) ON cafe_promotion_redemptions TO fitpod_cafe_runtime;
    GRANT SELECT,INSERT(customer_id,cafe_order_id,booking_id,payment_type,amount,payment_gateway,
      merchant_order_id,status,created_at),UPDATE(status,paid_at,gateway_transaction_id,cafe_cancelled_at)
      ON cafe_checkout_payments TO fitpod_cafe_runtime;`);
  const cutover=readFileSync(join(__dirname,'../../migrations/20261229_02_payment_cutover.sql'),'utf8');
  await query(cutover.match(/CREATE OR REPLACE FUNCTION public\.finish_unsuccessful_topup[\s\S]*?\$body\$;/)[0]);
  await query('REVOKE EXECUTE ON FUNCTION finish_unsuccessful_topup(text,boolean) FROM PUBLIC; GRANT EXECUTE ON FUNCTION finish_unsuccessful_topup(text,boolean) TO fitpod_booking_v4');
  const version = async () => (await first("SELECT count(*)::int AS n FROM audit_logs WHERE target_entity='wallet.status' AND details::jsonb->>'wallet'=$1",[wallet])).n;
  const transition = async (c,status,extra={}) => policy.transition(c,principal,{
    walletId:wallet,status,reason:'REVIEW',correlation:randomUUID(),expectedCount:await version(),...extra,
  });
  const set = (state,extra) => run(operator,c=>transition(c,state,extra));
  const inactive = {code:'WALLET_INACTIVE'};
  const create = (extra={}) => repo.createTopup({userId,amount:100,requestKey:randomUUID(),orderId:'WB-'+randomUUID(),...extra});
  const post = async receipt => repo.markTopupPaid({ ...receipt,
    expected: await repo.findTopupByOrderId(receipt.orderId) });
  const capture = orderId => ({orderId,paymentId:randomUUID(),amount:'100.00',currency:'LKR'});
  const book = async () => (await first('INSERT INTO bookings VALUES(gen_random_uuid()) RETURNING id')).id;
  const debit = (bookingId,amount='10.00') => tx(booking,c=>repo.recordBookingDebit(c,{
    walletId:wallet,customerId:owner,bookingId,amount,orderId:randomUUID(),
  }));
  // Hold a real row lock until PostgreSQL reports a waiting peer. No sleep-based ordering.
  async function race(role,firstAction,secondAction) {
    const c=await connect(role);
    try {
      await c.query('BEGIN');
      const result=await firstAction(c);
      const other=secondAction().then(value=>({value}),error=>({error}));
      let blocked=false;
      for(let i=0;i<100;i++){
        if((await first('SELECT EXISTS(SELECT FROM pg_stat_activity WHERE $1=ANY(pg_blocking_pids(pid))) AS waiting',[c.processID])).waiting){
          blocked=true; break;
        }
        await pause(15);
      }
      await c.query('COMMIT');
      const outcome=await other;
      if(!blocked && outcome.error) throw outcome.error;
      assert.ok(blocked,'Expected a blocked competing transaction');
      return {result,...outcome};
    } finally { await c.query('ROLLBACK'); c.release(); }
  }
  const freeze = fn=>race(operator,c=>transition(c,'INACTIVE'),fn);
  await t.test('effective Admin grants, SQL ACLs, audit failure, no-op, stale request and replay',async()=>{
    for(const role of [booking,cafeRole,'fitpod_shared_runtime','fitpod_cafe_ledger']){
      await assert.rejects(run(role,c=>transition(c,'INACTIVE')),{code:'42501'});
      await assert.rejects(as(role)("UPDATE wallets SET status='ACTIVE'"),{code:'42501'});
    }
    await assert.rejects(as(operator)('UPDATE wallets SET balance=1'),{code:'42501'});
    await assert.rejects(run(operator,c=>policy.transition(c,{user,adminPermissions:new Set()},{})),{statusCode:403});
    const before=await getWallet(), count=await version(), correlation=randomUUID();
    const conflict=randomUUID();
    await query("INSERT INTO audit_logs(id,action) VALUES($1,'LOGIN')",[conflict]);
    await assert.rejects(set('INACTIVE',{correlation:conflict}),{code:'23505'});
    assert.deepEqual(await getWallet(),before);
    assert.equal(await set('INACTIVE',{correlation}),true);
    assert.equal(await set('INACTIVE'),false);
    assert.equal(await version(),count+1);
    await assert.rejects(set('ACTIVE',{expectedCount:count}),/Stale/);
    await set('ACTIVE');
    assert.equal(await set('INACTIVE',{correlation}),false);
    assert.deepEqual(await getWallet(),before);
  });
  await t.test('Booking freeze, direct bypass denial, reads and concurrent reactivation',async()=>{
    const id=await book();
    assert.equal((await freeze(()=>debit(id))).error.code,inactive.code);
    await assert.rejects(runtime.query('UPDATE wallets SET balance=balance-1'),{code:'FW001'});
    assert.equal(await repo.getBalance(userId),100.25);
    assert.equal((await repo.getTransactions(userId,20)).length,1);
    assert.equal((await repo.getBookingWalletEligibility([owner],100,runtime)).size,0);
    assert.equal((await repo.getExactBookingWalletEligibility([{customerId:owner,amountCents:100}],runtime)).size,0);
    const won=await race(operator,c=>transition(c,'ACTIVE'),()=>debit(id));
    assert.equal(won.value.walletBalance,90.25);
    const funding=[{paymentId:won.value.paymentId,customerId:owner,amount:'10.00',currency:'LKR',originalPaymentMethod:'WALLET'}];
    const credit=()=>tx(booking,client=>refund.creditCancelledBookingPayments({client,bookingId:id,funding}));
    const returned=await freeze(credit);
    assert.equal(returned.value.length,1);
    assert.equal((await credit())[0].id,returned.value[0].id);
    assert.deepEqual(await getWallet(),{balance:'100.25',status:'INACTIVE'});
  });
  await t.test('group rejection is atomic, a settled group replay survives later freeze',async()=>{
    const member=randomUUID(), id=await book();
    await query('INSERT INTO customer_profiles(id) VALUES($1)',[member]);
    await query('INSERT INTO wallets(customer_id,balance) VALUES($1,50)',[member]);
    const charges=[member,owner].map(customerId=>({customerId,amountCents:100,authorizedCents:100}));
    const group=()=>tx(booking,c=>repo.debitGroupBookingWallets(c,{bookingId:id,charges}));
    await assert.rejects(group(),inactive);
    assert.equal((await first('SELECT count(*)::int n FROM payments WHERE booking_id=$1',[id])).n,0);
    await set('ACTIVE');
    const paid=await group();
    await set('INACTIVE');
    assert.deepEqual((await group()).map(p=>p.paymentId),paid.map(p=>p.paymentId));
    assert.equal((await getWallet()).balance,'99.25');
  });

  await t.test('Café checkout races freeze, rolls back attempt, credits an eligible inactive refund once',async()=>{
    const id=randomUUID();
    await query(`INSERT INTO cafe_orders(id,customer_id,total_amount,order_type,status,payment_method,checkout_key,pickup_at)
      VALUES($1,$2,10,'PRE_ORDER','PENDING','wallet',gen_random_uuid(),now()+interval '1 day')`,[id,owner]);
    await query('INSERT INTO order_items(order_id,item_id,quantity,unit_price) SELECT $1,id,1,10 FROM cafe_items',[id]);
    const pay=()=>tx(cafeRole,c=>cafe.initiate(c,userId,id,{previous:null,action:'pay',channel:'web'}));
    await set('ACTIVE');
    const denied=await freeze(pay);
    assert.equal(denied.error?.code,'WALLET_INACTIVE');
    assert.equal((await first('SELECT count(*)::int n FROM payments WHERE cafe_order_id=$1',[id])).n,0);
    await set('ACTIVE');
    assert.equal((await pay()).state,'PAID');
    const paid=await first('SELECT id FROM payments WHERE cafe_order_id=$1',[id]);
    await query("UPDATE cafe_orders SET status='CANCELLED' WHERE id=$1",[id]);
    const credit=()=>as(cafeRole)('SELECT cafe_wallet_entry($1,true) AS posted',[paid.id]);
    const returned=await freeze(credit);
    assert.equal(returned.value.rows[0].posted,true);
    await assert.rejects(credit(),/duplicate/);
    assert.deepEqual(await getWallet(),{balance:'99.25',status:'INACTIVE'});
  });
  await t.test('Café direct card handoff remains independent, no external checkout',async()=>{
    const id=randomUUID();
    await query("UPDATE users SET email='synthetic@example.com' WHERE id=$1",[userId]);
    await query(`INSERT INTO cafe_orders(id,customer_id,total_amount,order_type,status,payment_method,checkout_key,pickup_at)
      VALUES($1,$2,10,'PRE_ORDER','PENDING','online',gen_random_uuid(),now()+interval '1 day')`,[id,owner]);
    await query('INSERT INTO order_items(order_id,item_id,quantity,unit_price) SELECT $1,id,1,10 FROM cafe_items',[id]);
    const result=await tx(cafeRole,c=>cafe.initiate(c,userId,id,{previous:null,action:'pay',channel:'web',contactPhone:'0770000000'}));
    assert.equal(result.state,'PENDING');
    assert.equal(result.checkout.sandbox,true);
    assert.equal((await getWallet()).balance,'99.25');
  });
  const review=async()=> (await as('wallet_lab_reviewer')('SELECT merchant_order_id FROM wallet_lab.review')).rows.map(row=>row.merchant_order_id);
  await t.test('top-up admission serializes with freeze, active request replay and captured funds settle once',async()=>{
    await assert.rejects(create({simpleLan:true}),inactive);
    await set('ACTIVE');
    assert.equal((await freeze(()=>create())).error.code,inactive.code);
    await set('ACTIVE');
    const requestKey=randomUUID();
    const [pending,again]=await Promise.all([create({requestKey}),create({requestKey})]);
    assert.equal(again.orderId,pending.orderId);
    const receipt=capture(pending.orderId);
    const won=await freeze(()=>post(receipt));
    assert.equal(won.value.credited,true);
    assert.equal((await post(receipt)).credited,false);
    assert.deepEqual(await getWallet(),{balance:'199.25',status:'INACTIVE'});
    assert.deepEqual(await review(),[]);
  });
  await t.test('concurrent valid callbacks and delayed failure preserve one ledger credit',async()=>{
    await set('ACTIVE');
    const {orderId}=await create({simpleLan:true});
    const receipt=capture(orderId);
    const results=await Promise.all([post(receipt),post(receipt)]);
    assert.equal(results.filter(r=>r.credited).length,1);
    await repo.markTopupStatus({orderId,status:'cancelled'});
    assert.equal((await repo.findTopupByOrderId(orderId)).status,'paid');
    assert.equal((await getWallet()).balance,'299.25');
    await post(capture(orderId));
    assert.deepEqual(await review(),[orderId]);
  });
  await t.test('failed and cancelled callbacks retain evidence, duplicates and mismatches never reopen',async()=>{
    const notify=controller.createPayhereNotify();
    const md5=x=>createHash('md5').update(x).digest('hex').toUpperCase();
    const before=await getWallet();
    for(const status of ['cancelled','failed','pending']){
      const {orderId}=await create();
      if(status!=='pending') await repo.markTopupStatus({orderId,status});
      const amount=status==='pending'?'99.00':'100.00';
      const body={order_id:orderId,merchant_id:'fixture',payment_id:randomUUID(),payhere_amount:amount,
        payhere_currency:'LKR',status_code:'2',md5sig:'invalid'};
      let http;
      const send=()=>notify({body},{status(n){http=n;return this;},send(){}},e=>{throw e;});
      await send();
      assert.equal(http,400);
      assert.ok(!(await review()).includes(orderId));
      body.md5sig=md5('fixture'+orderId+amount+'LKR2'+md5(env.PAYHERE_WEB_MERCHANT_SECRET));
      await send();
      await send();
      assert.equal(http,status==='pending'?400:200);
      assert.equal((await review()).filter(id=>id===orderId).length,1);
      assert.equal((await repo.findTopupByOrderId(orderId)).status,status);
    }
    assert.deepEqual(await getWallet(),before);
    await assert.rejects(as('fitpod_shared_runtime')('SELECT * FROM wallet_lab.review'),{code:'42501'});
    await assert.rejects(runtime.query('DELETE FROM wallet_lab.capture'),{code:'42501'});
  });
  await t.test('conflicting pre-existing reference, absent reference and reused receipt never credit',async()=>{
    const before=await getWallet();
    const original=randomUUID();
    const a=capture((await create()).orderId);
    await query('UPDATE payments SET gateway_transaction_id=$1 WHERE merchant_order_id=$2',[original,a.orderId]);
    const b=capture((await create()).orderId);
    const c=capture((await create()).orderId);
    for(const receipt of [a,{...b,paymentId:a.paymentId},{...c,paymentId:undefined}]) {
      assert.equal((await post(receipt)).credited,false);
      assert.ok((await review()).includes(receipt.orderId));
    }
    assert.equal((await repo.findTopupByOrderId(a.orderId)).paymentId,original);
    assert.deepEqual(await getWallet(),before);
  });
  await t.test('receipt survives disconnect and settlement rollback, recovery credits once',async()=>{
    const receipt=capture((await create()).orderId);
    await run(booking,c=>policy.observe(c,receipt));
    assert.ok((await review()).includes(receipt.orderId));
    await query('REVOKE INSERT ON wallet_transactions FROM fitpod_booking_v4');
    try { await assert.rejects(post(receipt),{code:'42501'}); }
    finally { await query('GRANT INSERT ON wallet_transactions TO fitpod_booking_v4'); }
    assert.equal((await getWallet()).balance,'299.25');
    assert.equal((await repo.findTopupByOrderId(receipt.orderId)).status,'pending');
    assert.ok((await review()).includes(receipt.orderId));
    assert.equal((await post(receipt)).credited,true);
    assert.equal((await post(receipt)).credited,false);
    assert.ok(!(await review()).includes(receipt.orderId));
    assert.equal((await getWallet()).balance,'399.25');
  });
  await t.test('competing debits cannot overdraw and a debit locked before freeze commits first',async()=>{
    const ids=await Promise.all([book(),book()]);
    const result=await Promise.allSettled(ids.map(id=>debit(id,'300.00')));
    assert.equal(result.filter(r=>r.status==='fulfilled').length,1);
    const bookingId=await book();
    const won=await race(booking,c=>repo.recordBookingDebit(c,{walletId:wallet,customerId:owner,
      bookingId,amount:'1.00',orderId:randomUUID()}),()=>set('INACTIVE'));
    assert.equal(won.value,true);
    assert.deepEqual(await getWallet(),{balance:'98.25',status:'INACTIVE'});
  });
  await require('./walletAdminLifecycle')(t,{as,actor,wallet,userId,query,proposal,getWallet,controller});
};
