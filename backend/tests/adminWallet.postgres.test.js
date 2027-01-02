'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const { randomUUID, randomBytes } = require('node:crypto');
const jwt = require('jsonwebtoken');
const express = require('express');
const { pgBin, startFixtureDatabase } = require('./fixtures/staffSessionPostgres');
const { createAdminWalletRouter } = require('../src/modules/payments/routes/adminWalletRoutes');

test('Admin Wallet HTTP authorization and restricted ledger reads', { skip: !pgBin }, async t => {
  const pool = await startFixtureDatabase(t, { initialize: async () => {} });
  const [user, other, owner, second, id, empty, booking, cafe] = Array.from({length:8}, () => randomUUID());
  await pool.query(`
    CREATE TABLE users(id uuid primary key,name text,email text,password_hash text);
    CREATE TABLE customer_profiles(id uuid primary key,user_id uuid);
    CREATE TABLE wallets(id uuid primary key,customer_id uuid,balance numeric(12,2),
      created_at timestamptz default now(),updated_at timestamptz default now());
    CREATE TABLE payments(id uuid primary key,customer_id uuid,payment_type text,
      merchant_order_id text,booking_id uuid,cafe_order_id uuid);
    CREATE TABLE wallet_transactions(id uuid primary key default gen_random_uuid(),wallet_id uuid,
      payment_id uuid,amount numeric(12,2),transaction_type text,reference_id uuid,created_at timestamptz default now());
    CREATE TABLE booking_payment_refunds(wallet_transaction_id uuid UNIQUE,customer_id uuid,amount numeric,
      original_payment_id uuid,booking_id uuid);
    CREATE ROLE wallet_reader NOLOGIN;
    GRANT SELECT ON ALL TABLES IN SCHEMA public TO wallet_reader;`);
  await pool.query("INSERT INTO users VALUES ($1,'Ada %_','a@example.test',null),($2,'Bob','b@example.test',null)",[user,other]);
  await pool.query('INSERT INTO customer_profiles VALUES ($1,$2),($3,$4)',[owner,user,second,other]);
  await pool.query('INSERT INTO wallets(id,customer_id,balance) VALUES ($1,$2,1000.25),($3,$4,0)',[id,owner,empty,second]);
  await pool.query(`INSERT INTO payments VALUES ($1,$2,'BOOKING','B',gen_random_uuid(),null),
    ($3,$2,'CAFE_ORDER','C',null,gen_random_uuid())`,[booking,owner,cafe]);
  await pool.query(`INSERT INTO wallet_transactions(wallet_id,payment_id,amount,transaction_type)
    VALUES ($1,null,1000.25,'TOPUP'),($1,$2,100,'DEDUCTION'),($1,$3,50,'DEDUCTION'),($1,$3,50,'CREDIT')`,[id,booking,cafe]);
  await pool.query(`WITH credit AS (
    INSERT INTO wallet_transactions(wallet_id,amount,transaction_type,reference_id)
    SELECT $1,100,'CREDIT',booking_id FROM payments WHERE id=$2 RETURNING id,reference_id)
    INSERT INTO booking_payment_refunds SELECT id,$3,100,$2,reference_id FROM credit`,[id,booking,owner]);
  const snapshot = async () => (await pool.query(`SELECT (SELECT jsonb_agg(w ORDER BY id) FROM wallets w) wallets,
    (SELECT jsonb_agg(t ORDER BY id) FROM wallet_transactions t) ledger,
    (SELECT jsonb_agg(p ORDER BY id) FROM payments p) payments`)).rows;
  const before = await snapshot();
  const db = await pool.connect();
  try {
  await db.query('SET ROLE wallet_reader');
  await db.query('SET default_transaction_read_only=on');
  const app = express();
  const signingKey = randomBytes(48);
  const authVersion = randomUUID();
  let role = 'SUPER_ADMIN';
  let permissions = ['admin.portal.access','admin.portal.full_access','admin.wallets.read'];
  app.locals.staffAuthorization = {
    signingKey, revocationRepository:{ isRevoked:async () => false },
    identityRepository:{
      findEligibleStaff:async () => ({id:user,user_type:'STAFF',role}),
      findAdminAccess:async () => ({permissions,authVersion}),
    },
  };
  app.use('/api/admin/wallets',createAdminWalletRouter(db));
  const server = app.listen(0,'127.0.0.1');
  await once(server,'listening');
  t.after(() => server.close());
  async function read(path, expected=200, type='STAFF', method='GET') {
    const headers = {};
    if (type) headers.Authorization = 'Bearer ' + jwt.sign({
      userId:user,userType:type,role,authVersion,purpose:'staff-access',jti:randomUUID(),
    },signingKey,{issuer:'fitpod',audience:'fitpod-admin',expiresIn:60});
    const response = await fetch('http://127.0.0.1:'+server.address().port+'/api/admin/wallets'+path,{headers,method});
    assert.equal(response.status,expected);
    if (expected === 200) {
      assert.match(response.headers.get('cache-control'),/no-store/);
      return (await response.json()).data;
    }
  }
  await t.test('anonymous, customer, technical, legacy and missing-grant sessions denied', async () => {
    for (const path of ['', '/'+id, '/'+id+'/transactions']) {
      await read(path,401,null);
      await read(path,401,'CUSTOMER');
      role='SYSTEM_ADMIN';
      await read(path,403);
      role='ADMIN';
      await read(path,403);
      role='SUPER_ADMIN';
      const grant=permissions.pop();
      await read(path,403);
      permissions.push(grant);
    }
  });
  await t.test('literal search, ownership, exact decimals and cursor traversal', async () => {
    for (const search of ['Ada','A@example.test','%_',id,owner]) {
      const result = await read('?search='+encodeURIComponent(search));
      assert.deepEqual(result.items.map(w=>w.id),[id]);
    }
    assert.equal((await read('?search='+encodeURIComponent("' OR 1=1 --"))).items.length,0);
    const first = await read('?limit=1');
    const last = await read('?limit=1&cursor='+first.nextCursor);
    assert.deepEqual([first.items[0].id,last.items[0].id],[id,empty].sort());
    assert.equal(last.nextCursor,null);
    const wallet=await read('/'+id);
    assert.deepEqual(Object.keys(wallet).sort(),['balance','createdAt','customerId','email','id','name','transactionCount','updatedAt']);
    assert.equal(wallet.customerId,owner);
    assert.equal(wallet.balance,'1000.25');
    assert.equal(wallet.transactionCount,'5');
    assert.equal((await read('/'+empty)).balance,'0.00');
  });
  await t.test('same-time entries paginate and foreign cursors fail',async () => {
    const path='/'+id+'/transactions?limit=3';
    const first=await read(path);
    const last=await read(path+'&cursor='+first.nextCursor);
    const rows=[...first.items,...last.items];
    assert.deepEqual(rows.map(x=>x.kind).sort(),['booking','cafe','refund','refund','topup']);
    assert.deepEqual(rows.filter(x=>x.kind==='refund').map(x=>x.paymentReference).sort(),['B','C']);
    assert.equal(new Set(rows.map(x=>x.id)).size,5);
    assert.equal(rows.find(x=>x.kind==='booking').paymentReference,'B');
    assert.deepEqual((await read('/'+empty+'/transactions')).items,[]);
    await read('/'+empty+'/transactions?cursor='+first.nextCursor,400);
  });
  await t.test('invalid, missing and write requests leave records intact',async () => {
    for (const path of ['/bad','?limit=51','?limit=0','?cursor=x','?search=a&search=b','?other=1','?search='+'x'.repeat(121)]) await read(path,400);
    await read('/'+randomUUID(),404);
    await read('/'+randomUUID()+'/transactions',404);
    for (const method of ['POST','PUT','PATCH','DELETE']) await read('/'+id,404,'STAFF',method);
    assert.deepEqual(await snapshot(),before);
  });
  await t.test('query failures return unavailable instead of a balance', async () => {
    await db.query('BEGIN READ ONLY');
    await assert.rejects(db.query('SELECT 1/0'));
    await read('/'+id,503);
    await db.query('ROLLBACK');
  });
  } finally {
    db.release(true);
  }
});
