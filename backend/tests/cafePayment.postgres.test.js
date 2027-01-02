const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { pgBin, startFixtureDatabase } = require('./fixtures/staffSessionPostgres');
const fs = require('node:fs');
const path = require('node:path');

test('isolated Cafe checkout, settlement, inventory and staff rejection', {skip: !pgBin}, async t => {
  const password = randomUUID();
  const deploy = name => fs.readFileSync(path.resolve(__dirname,'../database/cafe',name+'.sql'),'utf8')
    .replace(/DO \$target\$[\s\S]*?\$target\$;/, `DO $$guard$$ BEGIN
      IF current_database()<>'postgres' OR current_user<>'fixture_dba' OR inet_server_addr()<>'127.0.0.1'::inet
      THEN RAISE EXCEPTION 'Fixture only'; END IF; END; $$guard$$;`);
  let runtime, booking;
  t.after(()=>booking?.end());
  t.after(()=>runtime?.end());
  const pool = await startFixtureDatabase(t, { initialize: async db => {
    await db.query('CREATE ROLE fixture_dba CREATEROLE; ALTER SCHEMA public OWNER TO fixture_dba; SET SESSION AUTHORIZATION fixture_dba');
    await db.query(fs.readFileSync(path.resolve(__dirname,'fixtures/cafeNeonBaseline.sql'),'utf8'));
    const sql = fs.readFileSync(path.resolve(__dirname,'../migrations/20261227_cafe_payments.sql'),'utf8')
      .replace("current_user='fitpod_fixture'", "current_user='fixture_dba'");
    const client = await db.connect();
    try {
      await client.query(`CREATE ROLE fitpod_shared_runtime;
        GRANT SELECT,INSERT,UPDATE,DELETE ON cafe_orders,order_items,cafe_order_status_history TO fitpod_shared_runtime;
        ALTER TABLE cafe_categories ADD description text, ADD sort_order integer, ADD created_at timestamptz, ADD updated_at timestamptz;
        ALTER TABLE cafe_items ADD description text, ADD image_url text, ADD created_at timestamptz, ADD updated_at timestamptz;`);
      await client.query(deploy('01-prerequisites'));
      await client.query(deploy('02-roles'));
      await client.query(`ALTER ROLE fitpod_cafe_runtime PASSWORD '${password}'`);
      await client.query(sql);
      await client.query(deploy('06-rollback-before-grants'));
      await client.query(sql.replace('COMMIT;', 'ROLLBACK;'));
      assert.equal((await client.query("SELECT to_regclass('public.cafe_order_finance') IS NULL AS absent")).rows[0].absent,true);
      await client.query(sql);
      await client.query(deploy('04-permissions'));
      await client.query(deploy('05-verify'));
      await assert.rejects(client.query(deploy('06-rollback-before-grants')), /Cutover started/);
      await client.query('ROLLBACK');
      await assert.rejects(client.query(sql), /partial Cafe migration/);
      await client.query('ROLLBACK');
      await client.query('RESET SESSION AUTHORIZATION');
      await client.query('BEGIN; SET LOCAL ROLE pg_read_all_data');
      await assert.rejects(client.query("UPDATE cafe_checkout_payments SET status='SUCCESS' WHERE false"),{code:'42501'});
      await client.query('ROLLBACK');
      await client.query('BEGIN; SET LOCAL ROLE pg_read_all_data');
      await assert.rejects(client.query("UPDATE payments SET status='SUCCESS' WHERE false"),{code:'42501'});
      await client.query('ROLLBACK');
      await client.query('BEGIN; SET LOCAL ROLE pg_read_all_data');
      await assert.rejects(client.query("UPDATE wallets SET balance=0 WHERE false"),{code:'42501'});
      await client.query('ROLLBACK');
    } finally {client.release();}
  }});
  runtime = new (require('pg').Pool)({host:'127.0.0.1',port:pool.options.port,
    database:'postgres',user:'fitpod_cafe_runtime',password,ssl:false,idleTimeoutMillis:500});
  assert.equal((await runtime.query('SELECT session_user AS login')).rows[0].login,'fitpod_cafe_runtime');
  for (const sql of ['UPDATE payments SET status=\'SUCCESS\' WHERE false','UPDATE wallets SET balance=0 WHERE false',
    'INSERT INTO wallet_transactions DEFAULT VALUES','DELETE FROM wallet_transactions WHERE false','INSERT INTO payments DEFAULT VALUES',
    'UPDATE cafe_orders SET total_amount=1 WHERE false','SET ROLE fitpod_cafe_ledger']) {
    await assert.rejects(runtime.query(sql),{code:'42501'});
  }
  const modulePath = require.resolve('../src/modules/cafe/repositories/cafePool');
  require.cache[modulePath] = { exports: runtime, loaded: true };
  const repo = require('../src/modules/cafe/repositories/cafeOrderRepository');
  const service = require('../src/modules/cafe/services/cafeOrderService');
  const payments = require('../src/modules/cafe/repositories/cafePaymentRepository');
  const user = randomUUID(), profile = randomUUID(), item = randomUUID();
  await pool.query("INSERT INTO users VALUES ($1,'Test User','test@example.invalid')", [user]);
  await pool.query("INSERT INTO customer_profiles VALUES ($1,$2,'0123456789')", [profile,user]);
  await pool.query("INSERT INTO wallets VALUES(gen_random_uuid(),$1,1000)",[profile]);

  await pool.query("INSERT INTO cafe_items SELECT $1,id,'Tea',250,true,null FROM cafe_categories",[item]);
  await pool.query('INSERT INTO raw_materials VALUES(gen_random_uuid(),1,true)');
  await pool.query('INSERT INTO recipe_items SELECT $1,id,1 FROM raw_materials',[item]);
  const bookingPayment = randomUUID();
  await pool.query(`WITH b AS (INSERT INTO bookings VALUES(gen_random_uuid()) RETURNING id)
    INSERT INTO payments(id,booking_id,customer_id,amount,payment_type,payment_gateway,status)
    SELECT $1,id,$2,100,'BOOKING','PAYHERE','PENDING' FROM b`,[bookingPayment,profile]);
  assert.equal((await runtime.query("UPDATE cafe_checkout_payments SET status='FAILED' WHERE id=$1",[bookingPayment])).rowCount,0);
  await assert.rejects(runtime.query('SELECT cafe_wallet_entry($1,false)',[bookingPayment]),{code:'P0002'});
  assert.equal((await pool.query('SELECT status FROM payments WHERE id=$1',[bookingPayment])).rows[0].status,'PENDING');
  const menu = await require('../src/modules/cafe/repositories/cafePublicMenuRepository').listPublicMenu(runtime);
  assert.ok(menu.items.some(i=>i.id===item));
  const create = (checkoutKey=randomUUID(), paymentMethod='wallet') => service.createCustomerOrder(user, {
    checkoutKey, paymentMethod, items:[{menuItemId:item, quantity:1, unitPrice:1}], total:1,
  });
  const pay = (id, previous=null, action='pay', owner=user) => repo.transaction(client =>
    payments.initiate(client,owner,id,{previous,action,channel:'web',amount:1}));
  const legacy = await service.listStaffOrders({bucket:'legacy'});
  assert.equal(legacy.length,10);
  assert.equal(legacy.filter(o=>o.status==='pending').length,7);
  assert.ok(legacy.every(o=>o.legacy && !o.paymentStatus));
  await assert.rejects(service.updateStaffStatus(legacy.find(o=>o.status==='pending').id,'accepted',user),{statusCode:409});
  const key = randomUUID();
  const [one,duplicate] = await Promise.all([create(key),create(key)]);
  assert.equal(one.id,duplicate.id);
  assert.equal(one.total,250);
  assert.equal((await service.listStaffOrders({})).length,1);
  await assert.rejects(pay(one.id,null,'pay',randomUUID()),{statusCode:404});
  await assert.rejects(service.updateStaffStatus(one.id,'accepted',user),{statusCode:409});
  await Promise.all([pay(one.id),pay(one.id)]);
  const read = id => service.getCustomerOrder(user,id);
  assert.equal((await read(one.id)).paymentStatus,'PAID');
  assert.equal((await service.listStaffOrders({})).length,2);
  const balance = async () => Number((await pool.query('SELECT balance FROM wallets')).rows[0].balance);
  assert.equal(await balance(),750);
  await assert.rejects(pay((await create()).id),/stock/);
  await pool.query(fs.readFileSync(path.resolve(__dirname,'../migrations/20261228_wallet_topup_requests.sql'),'utf8'));
  t.mock.method(require('../src/shared/db/db'), 'query', pool.query.bind(pool));
  const { historyPage } = require('../src/modules/payments/repositories/walletHistory');
  const history = async kind => (await historyPage(user,{kind,search:one.id})).transactions;
  assert.equal((await history('cafe')).length,1);
  assert.equal((await history('refund')).length,0);
  await service.updateStaffStatus(one.id,'rejected',user,'Unavailable');
  const refunds = await history('refund');
  assert.equal(refunds.length,1);
  assert.equal(refunds[0].cafeOrderId,one.id);
  assert.equal(refunds[0].type,'credit');
  assert.equal(refunds[0].posted,true);
  const filter = {kind:'cafe',search:one.id,method:'WALLET',limit:1};
  const first = await historyPage(user,filter);
  assert.ok(first.nextCursor);
  const second = await historyPage(user,{...filter,cursor:first.nextCursor});
  assert.notEqual(first.transactions[0].id,second.transactions[0].id);
  assert.equal((await historyPage(user,{...filter,status:'refunded'})).transactions[0].id,refunds[0].id);
  assert.equal((await historyPage(user,{...filter,method:'PAYHERE'})).transactions.length,0);
  assert.equal((await historyPage(randomUUID(),filter)).transactions.length,0);
  assert.equal((await read(one.id)).paymentStatus,'REFUNDED');
  assert.equal(await balance(),1000);
  await assert.rejects(service.updateStaffStatus(one.id,'rejected',user),{statusCode:409});
  const two = await create();
  await pay(two.id,null,'cancel');
  assert.equal((await read(two.id)).status,'cancelled');
  await pay(two.id);
  assert.equal(await balance(),1000);
  const customerCancel = (preview, actor=user, verified=null) => repo.transaction(db =>
    payments.cancelCustomerOrder(db,actor,preview.id,{...preview,reason:'Pickup time issue'},verified));
  const stockLevel = async () => Number((await pool.query('SELECT current_quantity FROM raw_materials')).rows[0].current_quantity);
  const checkCancellation = async () => {
    const before = await balance();
    const stock = await stockLevel();
    const unpaid = await read((await create()).id);
    await assert.rejects(customerCancel(unpaid,randomUUID()),{statusCode:404});
    await customerCancel(unpaid);
    assert.equal((await read(unpaid.id)).status,'cancelled');
    assert.equal(await stockLevel(),stock);
    const pending = await read((await create()).id);
    await pay(pending.id);
    await assert.rejects(customerCancel(pending),{statusCode:409});
    const paid = await read(pending.id);
    assert.equal(await stockLevel(),stock-1);
    const attempts = await Promise.allSettled([customerCancel(paid),customerCancel(paid)]);
    assert.equal(attempts.filter(a=>a.status==='fulfilled').length,1);
    assert.equal((await read(paid.id)).paymentStatus,'REFUNDED');
    assert.equal(await stockLevel(),stock);
    assert.equal(await balance(),before);
    const audit = await pool.query("SELECT changed_by,note FROM cafe_order_status_history WHERE order_id=$1 AND status='CANCELLED'",[paid.id]);
    assert.deepEqual(audit.rows,[{changed_by:user,note:'Pickup time issue'}]);
    assert.equal((await historyPage(user,{kind:'refund',search:paid.id})).transactions.length,1);
  };
  await checkCancellation();
  await pool.query('UPDATE wallets SET balance=10');
  const three = await create();
  await pay(three.id);
  const failed = await read(three.id);
  assert.equal(failed.paymentStatus,'FAILED');
  const unsuccessful = await historyPage(user,{kind:'cafe',method:'WALLET',status:'failed',search:three.id});
  assert.equal(unsuccessful.transactions.length,1);
  assert.equal(unsuccessful.transactions[0].posted,false);
  assert.equal(unsuccessful.transactions[0].type,'attempt');
  await pool.query('UPDATE wallets SET balance=1000');
  const other = await create();
  const race = await Promise.allSettled([pay(three.id,failed.paymentReference),pay(other.id)]);
  assert.equal(race.filter(x=>x.status==='fulfilled').length,1);
  assert.equal(await balance(),750);
  await pool.query('UPDATE raw_materials SET current_quantity=1');
  const retryable = await create();
  await pool.query('UPDATE wallets SET balance=0');
  await pay(retryable.id);
  const decline = await read(retryable.id);
  assert.equal(decline.paymentStatus,'FAILED');
  await pool.query('UPDATE wallets SET balance=750');
  await pay(retryable.id,decline.paymentReference);
  assert.equal((await read(retryable.id)).paymentStatus,'PAID');
  await service.updateStaffStatus(retryable.id,'rejected',user,'Unavailable');
  assert.equal(await balance(),750);
  // Synthetic notifications exercise the production verifier without contacting PayHere.
  process.env.PAYHERE_MERCHANT_ID='test';
  process.env.PAYHERE_SANDBOX='true';
  process.env.PAYHERE_WEB_MERCHANT_SECRET=randomUUID();
  process.env.PAYHERE_MERCHANT_SECRET=randomUUID();
  const digest = input => require('node:crypto').createHash('md5').update(input).digest('hex').toUpperCase();
  process.env.PUBLIC_BASE_URL='https://example.invalid';
  const online = await create(randomUUID(),'online');
  const {checkout} = await pay(online.id);
  assert.equal((await pay(online.id)).checkout,undefined);
  const event = {order_id:checkout.orderId,merchant_id:'test',status_code:'2',
    payhere_amount:'250.00',payhere_currency:'LKR',payment_id:'test-payment'};
  const notify = overrides => {
    const body = {...event,...overrides};
    body.md5sig ??= digest(body.merchant_id+body.order_id+body.payhere_amount+
      body.payhere_currency+body.status_code+digest(process.env.PAYHERE_WEB_MERCHANT_SECRET));
    return repo.transaction(client=>payments.notify(client,body));
  };
  const cancelled = await create(randomUUID(),'online');
  const original = (await pay(cancelled.id)).checkout.orderId;
  const pausedOrder = await create(randomUUID(),'online');
  const beforePause = await pool.query('SELECT count(*) FROM payments');
  const prePauseBalance = await balance();
  const prePauseStock = await stockLevel();
  const previousPause = process.env.PAYHERE_SANDBOX_CHECKOUT_PAUSED;
  process.env.PAYHERE_SANDBOX_CHECKOUT_PAUSED = 'true';
  try {
    await assert.rejects(pay(pausedOrder.id),{statusCode:503,code:'PAYHERE_CHECKOUT_PAUSED'});
    assert.deepEqual((await pool.query('SELECT count(*) FROM payments')).rows,beforePause.rows);
    assert.equal(await balance(),prePauseBalance);
    assert.equal(await stockLevel(),prePauseStock);
    assert.deepEqual(await pay(online.id,checkout.orderId),{state:'PENDING'});
    await assert.rejects(notify({md5sig:'invalid'}),{statusCode:400});
    await notify({order_id:original, status_code:'-1'});
    assert.equal((await read(cancelled.id)).paymentStatus,'CANCELLED');
  } finally {
    if (previousPause === undefined) delete process.env.PAYHERE_SANDBOX_CHECKOUT_PAUSED;
    else process.env.PAYHERE_SANDBOX_CHECKOUT_PAUSED = previousPause;
  }
  await assert.rejects(notify({payhere_amount:'1.00'}),{statusCode:400});
  const migration = name => fs.readFileSync(path.resolve(__dirname,'../migrations',name+'.sql'),'utf8');
  const apply = async sql => {
    const client = await pool.connect();
    try {
      await client.query('SET ROLE fixture_dba');
      await client.query(sql);
    } finally {
      await client.query('ROLLBACK; RESET ROLE');
      client.release();
    }
  };
  await pool.query(`CREATE ROLE fitpod_booking_v4 LOGIN PASSWORD '${password}';
    GRANT SELECT ON payments,customer_profiles TO fitpod_booking_v4;
    GRANT SELECT ON payments TO fitpod_shared_runtime;
    GRANT SELECT, INSERT(customer_id,balance), UPDATE(balance,updated_at) ON wallets TO fitpod_booking_v4;
    GRANT SELECT(wallet_id,payment_id,amount,transaction_type),
      INSERT(wallet_id,payment_id,amount,transaction_type,reference_id,description)
      ON wallet_transactions TO fitpod_booking_v4;
    GRANT INSERT,
      UPDATE(status,paid_at,gateway_transaction_id) ON payments TO fitpod_booking_v4;
`);
  const fixture = name => fs.readFileSync(path.join(__dirname,'fixtures',name+'.sql'),'utf8').replace(/\r\n/g,'\n');
  await apply(fixture('paymentRetirementData'));
  const template = fixture('paymentRetirement');
  const definition = async () => (await pool.query(
    "SELECT prosrc FROM pg_proc WHERE oid='public.m026_retired_ids()'::regprocedure")).rows[0].prosrc;
  async function fingerprints(source) {
    const projection = source.split('SELECT id FROM (')[1].split(') cohort')[0];
    const client = await pool.connect();
    try {
      await client.query("BEGIN READ ONLY; SET LOCAL timezone='UTC'; SET LOCAL datestyle='ISO, YMD'");
      return (await client.query(projection)).rows;
    } finally {
      await client.query('ROLLBACK');
      client.release();
    }
  }
  const baseline = await fingerprints(template);
  assert.equal(baseline.length,18);
  const allowed = baseline.map(({fingerprint}) => {
    assert.match(fingerprint,/^[0-9a-f]{64}$/);
    return "'" + fingerprint + "'";
  }).join(',');
  await apply(template.replace('__COHORT__',allowed));
  const originalRule = await definition();
  async function verifyRetirement() {
    assert.deepEqual(await fingerprints(await definition()),baseline);
    const ids = await booking.query('SELECT id FROM public.m026_retired_ids() AS r(id) ORDER BY id');
    assert.deepEqual(ids.rows.map(row=>row.id),baseline.map(row=>row.id));
    // A financial edit and a refund each disqualify one member. Roll back both.
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('UPDATE payments SET amount=amount+1 WHERE booking_id=$1',[baseline[0].id]);
      await client.query("INSERT INTO booking_payment_refunds SELECT booking_id,id FROM payments WHERE booking_id=$1 AND status='SUCCESS'",[baseline[1].id]);
      const reduced = await client.query('SELECT id FROM public.m026_retired_ids() AS r(id) ORDER BY id');
      assert.deepEqual(reduced.rows.map(row=>row.id),baseline.slice(2).map(row=>row.id));
    } finally {
      await client.query('ROLLBACK');
      client.release();
    }
  }
  booking = new (require('pg').Pool)({ host:'127.0.0.1', port:pool.options.port, database:'postgres', user:'fitpod_booking_v4', password, ssl:false, idleTimeoutMillis:500 });
  assert.equal((await booking.query('SELECT current_user')).rows[0].current_user,'fitpod_booking_v4');
  t.mock.method(require('../src/shared/db/bookingPools'),'getBookingPool',()=>booking);
  const wallet = require('../src/modules/payments/repositories/walletRepository');
  const topup = requestKey => wallet.createTopup({userId:user,requestKey,orderId:'WT-'+randomUUID(),amount:15});
  await verifyRetirement();
  const oldKey = randomUUID();
  const oldTopup = await topup(oldKey);
  const cancel = orderId => wallet.markTopupStatus({orderId,status:'cancelled'});
  await assert.rejects(cancel(oldTopup.orderId),{code:'42501'});
  const verifySql = fs.readFileSync(path.resolve(__dirname,'../database/payments/verify_20261229.sql'),'utf8');
  await apply(verifySql);
  await apply(migration('20261229_01_payment_expand'));
  await apply(verifySql);
  await verifyRetirement();
  const grants = fs.readFileSync(path.resolve(__dirname,'../database/payments/review_20261229_booking_insert.sql'),'utf8');
  await apply(grants);
  await assert.rejects(booking.query('INSERT INTO payments(cafe_order_id) VALUES(NULL)'),{code:'42501'});
  await assert.rejects(booking.query('INSERT INTO payments(topup_cancelled_at) VALUES(NULL)'),{code:'42501'});
  await booking.query("INSERT INTO payments(customer_id,booking_id,payment_type,amount,payment_gateway,merchant_order_id,status,paid_at) SELECT customer_id,booking_id,'BOOKING',1,'WALLET','fixture-booking','SUCCESS',now() FROM payments WHERE id=$1",[bookingPayment]);
  await cancel(oldTopup.orderId);
  await assert.rejects(runtime.query("SELECT public.finish_unsuccessful_topup('invalid',true)"),{code:'42501'});
  const cutover = migration('20261229_02_payment_cutover');
  const rollback = fs.readFileSync(path.resolve(__dirname,'../database/payments/rollback_20261229_cutover.sql'),'utf8');
  const verifyKey = async () => {
    const inserts = (await booking.query(
      "SELECT attname FROM pg_attribute WHERE attrelid='public.payments'::regclass AND attnum>0 AND NOT attisdropped AND has_column_privilege(current_user,attrelid,attnum,'INSERT')"
    )).rows.map(r=>r.attname).sort();
    const requestField = inserts.includes('request_key') ? 'request_key' : 'topup_request_key';
    assert.deepEqual(inserts,['customer_id','booking_id','payment_type','amount','payment_gateway',
      'merchant_order_id','status','paid_at',requestField].sort());
    await verifyRetirement();
    await apply(verifySql);
    assert.equal((await topup(oldKey)).orderId,oldTopup.orderId);
    assert.equal((await wallet.findTopupByRequest(oldKey,user)).status,'cancelled');
    assert.equal((await historyPage(user,{search:oldTopup.orderId})).transactions[0].status,'cancelled');
  };
  await verifyKey();
  // Historical inconsistencies must stop cutover without losing evidence.
  await pool.query('UPDATE payments SET topup_cancelled_at=now() WHERE id=$1',[bookingPayment]);
  await assert.rejects(apply(cutover), /incompatible historical evidence/);
  await verifyKey();
  await pool.query('UPDATE payments SET topup_cancelled_at=NULL WHERE id=$1',[bookingPayment]);
  await apply(cutover);
  await booking.query('SELECT public.finish_unsuccessful_topup($1,true)',[checkout.orderId]);
  assert.equal((await read(online.id)).paymentStatus,'PENDING');
  assert.equal((await read(cancelled.id)).status,'pending');
  await verifyKey();
  await assert.rejects(booking.query('UPDATE payments SET cancelled_at=now() WHERE false'),{code:'42501'});
  await assert.rejects(pool.query('UPDATE payments SET cancelled_at=now() WHERE id=$1',[bookingPayment]),{code:'23514'});
  await assert.rejects(runtime.query('UPDATE payments SET cancelled_at=now() WHERE false'),{code:'42501'});
  const newKey = randomUUID();
  const copies = await Promise.all(Array.from({length:8},()=>topup(newKey)));
  assert.equal(new Set(copies.map(o=>o.orderId)).size,1);
  const nextId = copies[0].orderId;
  await Promise.all([cancel(nextId),cancel(nextId)]);
  await wallet.markTopupStatus({orderId:nextId,status:'failed'});
  assert.equal((await wallet.findTopupByOrderId(nextId)).status,'cancelled');
  assert.equal((await wallet.markTopupPaid({orderId:nextId,paymentId:'late-test',expected:await wallet.findTopupByOrderId(nextId),amount:'15.00',currency:'LKR'})).credited,false);
  const failure = await topup(randomUUID());
  await wallet.markTopupStatus({orderId:failure.orderId,status:'failed'});
  assert.equal((await wallet.findTopupByOrderId(failure.orderId)).status,'failed');
  assert.equal(await balance(),750);
  const consolidatedRule = await definition();
  await apply(rollback);
  assert.equal(await definition(),originalRule);
  await verifyKey();
  assert.equal((await wallet.findTopupByRequest(newKey,user)).status,'cancelled');
  await apply(cutover);
  assert.equal(await definition(),consolidatedRule);
  await verifyKey();
  assert.equal((await read(cancelled.id)).paymentStatus,'CANCELLED');
  // New attempts through the same checked view use the shared column.
  const secondAttempt = (await pay(cancelled.id,original)).checkout.orderId;
  await notify({order_id:secondAttempt,status_code:'-1'});
  assert.equal((await read(cancelled.id)).paymentStatus,'CANCELLED');
  assert.equal((await read(cancelled.id)).status,'pending');
  const retry = (await pay(cancelled.id,secondAttempt)).checkout.orderId;
  assert.notEqual(retry,original);
  await notify({order_id:original, status_code:'-1'});
  assert.equal((await read(cancelled.id)).paymentStatus,'PENDING');
  await pay(cancelled.id,retry,'cancel');
  assert.equal((await read(cancelled.id)).paymentStatus,'PENDING');
  await Promise.all([notify(),notify()]);
  assert.equal((await read(online.id)).paymentStatus,'PAID');
  const paidStock = await stockLevel();
  for (const status of ['accepted','preparing','ready','completed']) {
    await service.updateStaffStatus(online.id,status,user);
    assert.equal((await read(online.id)).status,status);
    assert.equal(await stockLevel(),paidStock);
  }
  await assert.rejects(service.updateStaffStatus(online.id,'completed',user),{statusCode:409});
  assert.equal(await stockLevel(),paidStock);
  assert.equal(await balance(),750);
  await notify({order_id:retry,payment_id:'late'});
  await notify({order_id:retry,payment_id:'late'});
  assert.equal((await read(cancelled.id)).paymentStatus,'REFUNDED');
  assert.equal(await balance(),1000);
  assert.equal(Number((await pool.query('SELECT current_quantity FROM raw_materials')).rows[0].current_quantity),0);
  await pool.query('UPDATE raw_materials SET current_quantity=1');
  await pool.query(`INSERT INTO cafe_promotions(name,promo_code,discount_type,discount_value,eligibility_scope,
    audience_type,starts_at,ends_at,is_active) VALUES ('Offer','TEST','fixed_amount',1.36,'selected_targets',
    'all_customers',now()-interval '1 hour',now()+interval '1 hour',true)`);
  await pool.query('INSERT INTO cafe_promotion_products SELECT id,$1 FROM cafe_promotions',[item]);
  await assert.rejects(service.createCustomerOrder(user,{checkoutKey:randomUUID(),paymentMethod:'wallet',
    items:[{menuItemId:item,quantity:1}],promoCode:'unknown'}),{statusCode:409});
  const discounted = await service.createCustomerOrder(user,{checkoutKey:randomUUID(),paymentMethod:'wallet',
    items:[{menuItemId:item,quantity:1}],promoCode:'test'});
  assert.equal(discounted.total,248.64);
  await pay(discounted.id);
  assert.equal((await pool.query('SELECT redemption_state FROM cafe_promotion_redemptions')).rows[0].redemption_state,'redeemed');
  await customerCancel(await read(discounted.id));
  assert.equal((await pool.query('SELECT redemption_state FROM cafe_promotion_redemptions')).rows[0].redemption_state,'released');
  const report = await require('../src/modules/cafe/repositories/cafeReportRepository').getReport({
    from:'2000-01-01',to:'2100-01-01',timeZone:'Asia/Colombo',granularity:'day',orderType:'mobile',
  });
  assert.equal(Number(report.summary.sales),250);
  assert.ok(report.orders.some(o=>o.payment_status==='REFUNDED' && o.payment_reference));
  assert.ok(report.orders.some(o=>o.payment_status==='PAID' && o.status_label==='Completed'));
  assert.equal((await pool.query("SELECT count(*)::int n FROM cafe_orders WHERE checkout_key IS NULL")).rows[0].n,13);
  assert.equal((await pool.query("SELECT count(*)::int n FROM payments WHERE payment_type='CAFE_ORDER' AND status='FAILED' AND cancelled_at IS NOT NULL")).rows[0].n,2);
  await pool.query('INSERT INTO staff_profiles VALUES(gen_random_uuid(),$1)',[user]);
  const walk = await service.createWalkInOrder(user,{customerName:'Fixture',items:[{menuItemId:item,quantity:1}]});
  assert.equal(walk.status,'accepted');
  await pool.query(deploy('05-verify').replace("current_user<>'fixture_dba'", "current_user<>'fitpod_fixture'"));
  const ledger = await pool.query(`SELECT FROM wallet_transactions w LEFT JOIN payments p ON p.id=w.payment_id
    WHERE p.id IS NULL OR p.cafe_order_id<>w.reference_id OR p.customer_id<>$1 OR p.amount<>w.amount
      OR p.status<>'SUCCESS' OR p.payment_type<>'CAFE_ORDER' OR p.booking_id IS NOT NULL`,[profile]);
  assert.equal(ledger.rowCount,0);
  assert.equal((await pool.query("SELECT count(*)::int n FROM payments WHERE payment_type='CAFE_ORDER' AND status='SUCCESS' AND payment_gateway='PAYHERE'")).rows[0].n,2);
  await checkCancellation();
  const cards = require('../src/modules/cafe/services/cafeCardRefund');
  const card = await service.createCustomerOrder(user,{checkoutKey:randomUUID(),paymentMethod:'online',
    items:[{menuItemId:item,quantity:1}],promoCode:'test'});
  const redemption = async () => (await pool.query(
    'SELECT redemption_state FROM cafe_promotion_redemptions WHERE order_id=$1',[card.id])).rows[0].redemption_state;
  const cardRef = (await pay(card.id)).checkout.orderId;
  await assert.rejects(customerCancel(await read(card.id)),{statusCode:409});
  await notify({order_id:cardRef,payment_id:'123456',payhere_amount:'248.64'});
  assert.equal(await redemption(),'redeemed');
  assert.equal(await stockLevel(),0);
  const cardPreview = await read(card.id);
  await assert.rejects(customerCancel(cardPreview),{statusCode:409});
  await pool.query(migration('20261230_cafe_card_refunds'));
  for (const sql of ['DELETE FROM cafe_card_refunds WHERE false',
    'UPDATE cafe_card_refunds SET requested_at=now() WHERE false',
    "INSERT INTO cafe_card_refunds(payment_id,state) VALUES(gen_random_uuid(),'REFUND_PROCESSED')"]) {
    await assert.rejects(runtime.query(sql),{code:'42501'});
  }
  process.env.FITPOD_CAFE_CARD_REFUNDS='sandbox';
  process.env.PAYHERE_APP_ID=randomUUID();
  process.env.PAYHERE_APP_SECRET=randomUUID();
  let remote = 'RECEIVED', posts = 0, mode = 'ok', currentRef = cardRef, externalId = 123456;
  t.mock.method(global,'fetch',async (url, options)=>({ok:true,json:async()=>{
    assert.ok(url.startsWith('https://sandbox.payhere.lk/merchant/v1/'));
    if (url.endsWith('/token')) return {access_token:randomUUID()};
    if (url.endsWith('/refund')) {
      assert.equal(options.method,'POST');
      const body=JSON.parse(options.body);
      assert.equal(body.payment_id,String(externalId));
      assert.equal('amount' in body,false);
      posts++;
      if (mode === 'timeout') throw Error('Simulated connection loss');
      if (mode === 'failed') return {status:-1};
      if (mode === 'instant') remote='REFUNDED';
      return {status:1,data:externalId+1};
    }
    if (mode==='lookup-error') throw Error('Lookup unavailable');
    return {status:1,data:[{payment_id:externalId,order_id:currentRef,payment_method:{method:'VISA'},amount:currentRef===cardRef?248.64:250,currency:'LKR',status:remote}]};
  }}));
  const originalBalance = await balance();
  const queryRuntime = runtime.query.bind(runtime);
  const branchProbe = t.mock.method(runtime, 'query', (sql,...args) =>
    sql.includes("current_setting('neon.branch_id'") ?
      {rows:[{branch:'br-green-sunset-ao1gag58',local_fixture:false}]} : queryRuntime(sql,...args));
  process.env.FITPOD_CAFE_REFUND_SANDBOX_BRANCH='br-green-sunset-ao1gag58';
  assert.equal(await cards.preflight(card.id,user),null);
  await assert.rejects(cards.processNext(),/unavailable/);
  assert.equal(posts,0);
  branchProbe.mock.restore();
  delete process.env.FITPOD_CAFE_REFUND_SANDBOX_BRANCH;
  const verified = await cards.preflight(card.id,user);
  await customerCancel(cardPreview,user,verified);
  await assert.rejects(customerCancel(cardPreview,user,verified),{statusCode:409});
  assert.equal((await read(card.id)).cardRefundStatus,'REFUND_REQUESTED');
  assert.equal(await redemption(),'released');
  assert.equal(await stockLevel(),1);
  mode='lookup-error';
  await assert.rejects(cards.processNext(),/Lookup unavailable/);
  assert.equal(posts,0);
  assert.equal((await read(card.id)).cardRefundStatus,'REFUND_REQUESTED');
  mode='ok';
  for (const [value,expected] of [['RECEIVED','REFUND_PENDING'],['REFUND REQUESTED','REFUND_PENDING'],
    ['REFUND PROCESSING','REFUND_PROCESSING'],['REFUNDED','REFUND_PROCESSED']]) {
    remote=value;
    await pool.query('UPDATE cafe_card_refunds SET checked_at=NULL');
    await Promise.all([cards.processNext(),cards.processNext()]);
    assert.equal((await read(card.id)).cardRefundStatus,expected);
  }
  assert.equal(posts,1);
  assert.equal(await balance(),originalBalance);
  assert.equal((await read(card.id)).paymentStatus,'PAID');
  for (mode of ['instant','failed','timeout']) {
    remote='RECEIVED';
    externalId++;
    const nextCard = await create(randomUUID(),'online');
    currentRef = (await pay(nextCard.id)).checkout.orderId;
    await notify({order_id:currentRef,payment_id:String(externalId)});
    externalId++;
    assert.equal(await cards.preflight(nextCard.id,user),null);
    externalId--;
    const approved = await cards.preflight(nextCard.id,user);
    await customerCancel(await read(nextCard.id),user,approved);
    const priorPosts = posts;
    if (mode === 'timeout') {
      await assert.rejects(cards.processNext(),/connection loss/);
      assert.equal((await read(nextCard.id)).cardRefundStatus,'REFUND_PENDING');
      await pool.query('UPDATE cafe_card_refunds SET checked_at=NULL');
      remote='REFUNDED';
    }
    await cards.processNext();
    assert.equal(posts,priorPosts+1);
    assert.equal((await read(nextCard.id)).cardRefundStatus,mode==='failed'?'REFUND_FAILED':'REFUND_PROCESSED');
    assert.equal(await balance(),originalBalance);
    assert.equal(await stockLevel(),1);
  }
  await pool.query('UPDATE raw_materials SET current_quantity=2');
  const accepted = await create();
  await pay(accepted.id);
  const originalPreview = await read(accepted.id);
  await service.updateStaffStatus(accepted.id,'accepted',user);
  await assert.rejects(customerCancel(originalPreview),{statusCode:409});
  const staffRace = await create();
  await pay(staffRace.id);
  const preview = await read(staffRace.id);
  const outcomes = await Promise.allSettled([service.updateStaffStatus(staffRace.id,'accepted',user),customerCancel(preview)]);
  assert.equal(outcomes.filter(a=>a.status==='fulfilled').length,1);
  await assert.rejects(customerCancel(preview),{statusCode:409});
  await assert.rejects(customerCancel(await read(online.id)),{statusCode:409});
  const successKey = randomUUID();
  const success = await topup(successKey);
  const beforeCredit = await balance();
  const expected = await wallet.findTopupByOrderId(success.orderId);
  const settlements = await Promise.all([1,2].map(()=>wallet.markTopupPaid({expected,amount:'15.00',currency:'LKR',
    orderId:success.orderId,paymentId:'fixture-credit'})));
  assert.equal(settlements.filter(r=>r.credited).length,1);
  await cancel(success.orderId);
  assert.equal(await balance(),beforeCredit+15);
  assert.equal((await topup(successKey)).status,'paid');
  assert.equal((await historyPage(user,{kind:'topup',search:success.orderId})).transactions.length,1);

  // Two competing paid orders each need four units across two menu items.
  const secondItem = randomUUID();
  await pool.query("INSERT INTO cafe_items SELECT $1,id,'Second drink',50,true,null FROM cafe_categories",[secondItem]);
  await pool.query('INSERT INTO recipe_items SELECT $1,id,2 FROM raw_materials',[secondItem]);
  await pool.query('UPDATE raw_materials SET current_quantity=4,is_active=true');
  await pool.query('UPDATE wallets SET balance=2000 WHERE customer_id=$1',[profile]);
  const batch = () => service.createCustomerOrder(user,{checkoutKey:randomUUID(),paymentMethod:'wallet',
    items:[{menuItemId:item,quantity:2},{menuItemId:secondItem,quantity:1}]});
  const orders = await Promise.all([batch(),batch()]);
  const results = await Promise.allSettled(orders.map(o=>pay(o.id)));
  assert.equal(results.filter(r=>r.status==='fulfilled').length,1);
  assert.match(results.find(r=>r.status==='rejected').reason.message,/stock/i);
  assert.equal(await stockLevel(),0);
  assert.equal(await balance(),1450);

  const lifecycle = migration('20270101_payment_lifecycle').replace("current_user='fitpod_fixture'", "current_user='fixture_dba'");
  const undoLifecycle = fs.readFileSync(path.resolve(__dirname,'../database/payments/rollback_20270101_payment_lifecycle.sql'),'utf8')
    .replace("current_user='fitpod_fixture'", "current_user='fixture_dba'");
  const preserved = async () => (await pool.query(
    "SELECT id,amount,created_at,paid_at,merchant_order_id,gateway_transaction_id FROM payments ORDER BY id")).rows;
  const beforeLifecycle = await preserved();
  await apply(lifecycle);
  const verifyLifecycle = fs.readFileSync(path.resolve(__dirname,'../database/checks/20270101_payment_lifecycle_verify.sql'),'utf8');
  await apply(verifyLifecycle);
  assert.deepEqual(await preserved(),beforeLifecycle);
  const migrated = await pool.query("SELECT count(*)::int AS n FROM payments WHERE status='CANCELLED' AND cancelled_at IS NOT NULL");
  assert.ok(migrated.rows[0].n>=2);
  await apply(undoLifecycle);
  assert.deepEqual(await preserved(),beforeLifecycle);
  assert.equal((await pool.query("SELECT count(*)::int AS n FROM payments WHERE status='CANCELLED'")).rows[0].n,0);
  await apply(lifecycle);

  // Verified late top-up gets one durable review and does not credit the Wallet.
  const late = await topup(randomUUID());
  await cancel(late.orderId);
  const ledgerBefore = await balance();
  const settlement = require('../src/modules/payments/services/walletSettlement');
  const retrieval = t.mock.method(settlement, 'lookup', async orderId => ({
    order_id: orderId, payment_id: 'late-credit', status: 'RECEIVED', amount: '15.00', currency: 'LKR',
  }));
  const retried = await Promise.all([1,2].map(() => settlement.reconcile(late.orderId)));
  assert.deepEqual(retried, ['review', 'review']);
  retrieval.mock.restore();
  assert.equal(await balance(),ledgerBefore);
  const lateRow = (await pool.query("SELECT status,cancelled_at," +
    " (SELECT count(*)::int FROM payhere_payment_review WHERE payment_id=p.id AND event='LATE_SUCCESS') AS reviews" +
    " FROM payments p WHERE merchant_order_id=$1",[late.orderId])).rows[0];
  assert.equal(lateRow.status,'CANCELLED');
  assert.ok(lateRow.cancelled_at);
  assert.equal(lateRow.reviews,1);

  const disputed = await topup(randomUUID());
  await booking.query("SELECT public.record_payhere_payment_review($1,'TOPUP',15,'CHARGEBACK')",[disputed.orderId]);
  const disputedTarget = await wallet.findTopupByOrderId(disputed.orderId);
  await assert.rejects(wallet.markTopupPaid({orderId:disputed.orderId,paymentId:'out-of-order',
    expected:disputedTarget,amount:'15.00',currency:'LKR'}),{code:'23514'});
  assert.equal(await balance(),ledgerBefore);
  assert.equal((await wallet.findTopupByOrderId(disputed.orderId)).paymentOutcome,'PENDING');
  await assert.rejects(runtime.query("SELECT public.record_payhere_payment_review($1,'TOPUP',15,'CHARGEBACK')",[disputed.orderId]),{code:'42501'});

  await assert.rejects(pool.query("UPDATE payments SET status='EXPIRED',payment_expires_at=now()-interval '1 minute' WHERE merchant_order_id=$1",[disputed.orderId]),{code:'23514'});
  const expiry = (await pool.query(`INSERT INTO payments(customer_id,payment_type,payment_gateway,amount,status,payment_expires_at)
    VALUES ($1,'TOPUP','WALLET',15,'PENDING',now()-interval '1 minute') RETURNING id`,[profile])).rows[0].id;
  assert.equal((await pool.query("UPDATE payments SET status='EXPIRED' WHERE id=$1 RETURNING status",[expiry])).rows[0].status,'EXPIRED');
  await assert.rejects(apply(undoLifecycle),/cannot be represented/);
});
