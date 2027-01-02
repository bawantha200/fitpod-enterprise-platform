'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const settlement = require('../src/modules/payments/services/walletSettlement');
const repo = require('../src/modules/payments/repositories/walletRepository');

test('sandbox retrieval uses OAuth and a single unambiguous response', async t => {
  const values = {PAYHERE_SANDBOX:'true', PAYHERE_APP_ID:randomUUID(),
    PAYHERE_APP_SECRET:randomUUID(), PAYHERE_MERCHANT_ID:randomUUID()};
  for (const [key,value] of Object.entries(values)) {
    const previous = process.env[key];
    t.after(() => { if (previous === undefined) delete process.env[key]; else process.env[key]=previous; });
    process.env[key]=value;
  }
  const row = {order_id:'WT-test',payment_id:123,status:'RECEIVED',amount:100,currency:'LKR'};
  let data = [row], scope = 'SANDBOX', reads = 0;
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(options.redirect, 'error');
    assert.ok(options.signal);
    if (url === 'https://sandbox.payhere.lk/merchant/v1/oauth/token') {
      assert.equal(options.method, 'POST');
      assert.ok(options.headers.Authorization.startsWith('Basic '));
      return {ok:true,json:async()=>({access_token:randomUUID(),scope})};
    }
    reads++;
    assert.equal(url,'https://sandbox.payhere.lk/merchant/v1/payment/search?order_id=WT-test');
    assert.ok(options.headers.Authorization.startsWith('Bearer '));
    return {ok:true,json:async()=>({status:1,data})};
  });
  assert.deepEqual(await settlement.lookup(row.order_id),row);
  data=[row,row];
  assert.equal(await settlement.lookup(row.order_id),null);
  data=[];
  assert.equal(await settlement.lookup(row.order_id),null);
  scope='LIVE';
  assert.equal(await settlement.lookup(row.order_id),null);
  assert.equal(reads,3);
});

test('unavailable retrieval exhausts a bounded read-only recovery without posting',async t=>{
  let calls=0;
  t.mock.method(repo,'findTopupByOrderId',async()=>({status:'pending',amount:100}));
  t.mock.method(repo,'markTopupPaid',async()=>assert.fail('unexpected settlement'));
  t.mock.method(settlement,'lookup',async()=>{calls++;throw new Error('offline');});
  assert.equal(await settlement.recover('WT-synthetic'),'retry');
  assert.equal(calls,3);
});

test('scoped recovery revalidates after a transaction abort and never retries permission failures',async t=>{
  let reads=0, attempts=0;
  t.mock.method(repo,'findTopupByOrderId',async()=>({status:'pending',amount:100}));
  t.mock.method(settlement,'lookup',async id=>{
    reads++;
    return {order_id:id,payment_id:123,amount:100,currency:'LKR',status:'RECEIVED'};
  });
  t.mock.method(repo,'markTopupPaid',async()=>{
    if (++attempts===1) throw Object.assign(Error(),{code:'40001'});
    if (attempts===2) return {credited:true};
    throw Object.assign(Error(),{code:'42501'});
  });
  assert.equal(await settlement.recover('WT-synthetic'),'settled');
  assert.equal(reads,2);
  await assert.rejects(settlement.recover('WT-synthetic'),{code:'42501'});
  assert.equal(attempts,3);
});
