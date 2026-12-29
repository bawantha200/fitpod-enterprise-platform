// Disposable PostgreSQL only. Minimal payment views for contract testing, no migrations or grants.
const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID, createHash } = require('node:crypto');
const { readFileSync } = require('node:fs');
const { pgBin, startFixtureDatabase } = require('./fixtures/staffSessionPostgres');
const payment = require('../src/modules/cafe/repositories/cafePaymentRepository');

test('missing phone, explicit retry, native checkout and synthetic signed callback', {skip: !pgBin}, async t => {
  const db = await startFixtureDatabase(t, { initialize: async pool => {
    const schema = readFileSync(require.resolve('./fixtures/cafeNeonBaseline.sql'),'utf8').split('INSERT INTO users')[0];
    await pool.query(schema.replace('CREATE TABLE cafe_orders(', 'CREATE TABLE cafe_orders(checkout_key text,')
      .replace('CREATE TABLE payments(', 'CREATE TABLE payments(cafe_cancelled_at timestamptz,'));
    await pool.query(`
      CREATE VIEW cafe_checkout_payments AS SELECT * FROM payments WHERE payment_type='CAFE_ORDER';
      CREATE VIEW cafe_order_finance AS SELECT o.id order_id, p.merchant_order_id payment_reference,
        coalesce(p.status,'PENDING') payment_status FROM cafe_orders o LEFT JOIN payments p ON p.cafe_order_id=o.id;
      INSERT INTO users SELECT gen_random_uuid(),'Test Customer','test@example.invalid';
      INSERT INTO customer_profiles SELECT gen_random_uuid(),id,NULL FROM users;
      INSERT INTO cafe_categories SELECT gen_random_uuid(),true;
      INSERT INTO cafe_items SELECT gen_random_uuid(),id,'Latte',700,true,NULL FROM cafe_categories;
      INSERT INTO cafe_items SELECT gen_random_uuid(),id,'Americano',550,true,NULL FROM cafe_categories;
      INSERT INTO cafe_orders(id,customer_id,checkout_key,total_amount,order_type,status,payment_method,pickup_at)
        SELECT gen_random_uuid(),id,'test',1250,'PRE_ORDER','PENDING','online',now()+interval '2 hours' FROM customer_profiles;
      INSERT INTO order_items(order_id,item_id,quantity,unit_price)
        SELECT o.id,i.id,1,i.selling_price FROM cafe_orders o CROSS JOIN cafe_items i;`);
  }});
  const client = await db.connect();
  const env = {PAYHERE_SANDBOX:'true',PAYHERE_MERCHANT_ID:'fixture',PAYHERE_MERCHANT_SECRET:randomUUID(),
    PAYHERE_WEB_MERCHANT_SECRET:randomUUID(), PUBLIC_BASE_URL:'https://example.invalid'};
  for(const [key,value] of Object.entries(env)) {
    const old = process.env[key];
    process.env[key] = value;
    t.after(()=>{ if(old===undefined) delete process.env[key]; else process.env[key]=old; });
  }
  try {
    await client.query('BEGIN');
    const {rows:[{id,user_id}]}=await client.query('SELECT o.id,c.user_id FROM cafe_orders o JOIN customer_profiles c ON c.id=o.customer_id');
    const pay = contactPhone => payment.initiate(client,user_id,id,{action:'pay',channel:'mobile',previous:null,contactPhone});
    for(const phone of [undefined,'invalid']) await assert.rejects(pay(phone),{statusCode:409,cafeCode:'PHONE_REQUIRED'});
    assert.equal((await client.query('SELECT FROM payments')).rowCount,0);
    const {checkout}=await pay('077 000 0000');
    assert.equal(checkout.phone,'0770000000');
    assert.equal(checkout.amount,'1250.00');
    assert.equal(checkout.currency,'LKR');
    assert.match(checkout.orderId,/^CM-[a-f0-9]{32}$/);
    assert.equal(checkout.notifyUrl,'https://example.invalid/api/cafe/payhere/notify');
    assert.equal((await pay()).checkout,undefined);
    assert.equal((await client.query('SELECT FROM payments')).rowCount,1);
    assert.equal((await client.query('SELECT phone FROM customer_profiles')).rows[0].phone,null);
    const md5 = s => createHash('md5').update(s).digest('hex').toUpperCase();
    const event={merchant_id:'fixture',order_id:checkout.orderId,payhere_amount:'1250.00',payhere_currency:'LKR',
      payment_id:'synthetic',status_code:'2',md5sig:'invalid'};
    await assert.rejects(payment.notify(client,event),{statusCode:400});
    event.md5sig=md5('fixture'+checkout.orderId+'1250.00LKR2'+md5(env.PAYHERE_MERCHANT_SECRET));
    await payment.notify(client,event);
    await payment.notify(client,event);
    assert.equal((await client.query("SELECT FROM payments WHERE status='SUCCESS'")).rowCount,1);
  } finally { await client.query('ROLLBACK'); client.release(); }
});
