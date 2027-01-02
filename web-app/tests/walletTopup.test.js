import test from 'node:test';
import assert from 'node:assert/strict';
import { validAmount, checkoutForm, recovery, verifyOrder, presets } from '../src/customer/features/wallet/models/topup.js';

const id = 'WB-261221-ABC123';
const order = { orderId: id, sandbox: true, checkoutUrl: 'https://sandbox.payhere.lk/pay/checkout',
  hash: 'fixture', merchantId: 'fixture', notifyUrl: 'https://example.invalid/notify',
  currency: 'LKR', amount: '2000.00', extra: 'excluded' };
const origin = 'https://localhost:5173';
const response = (status, orderId = id) => ({ data: { success: true, data: {
  status, orderId, creditConfirmed:status==='paid', verification:'credited', transactionId:'ledger', amount: 2000, newBalance: null, extra: 'excluded',
} } });
const run = read => verifyOrder(id, read, new AbortController().signal, async () => {});

test('whole rupees only, without truncating or silently correcting invalid amounts', () => {
  assert.deepEqual(presets, [500, 1000, 2000, 5000, 10000]);
  for (const n of [1, ...presets, 1000000]) assert.equal(validAmount(String(n)), true);
  for (const value of ['', '0', '01', '1.2', '-5', '1e5', '1000001', '12345678']) assert.equal(validAmount(value), false);
});

test('redirect is only a lookup hint and cannot replace a known order', () => {
  for (const action of ['return', 'cancel']) {
    const query = '?payment=' + action + '&order_id=' + id;
    assert.equal(recovery(null, query), id);
    assert.equal(recovery('WB-261221-111111', query), 'WB-261221-111111');
  }
  assert.equal(recovery(null, '?payment=cancel'), 'unknown');
  assert.equal(recovery('creating', ''), 'unknown');
  assert.equal(recovery(id, ''), id);
  assert.equal(recovery(null, ''), null);
});

test('gateway form allowlists fields, origin, currency and reviewed amount', () => {
  const form = checkoutForm(order, '2000', origin);
  assert.equal(form.fields.extra, undefined);
  assert.equal(form.fields.cancel_url, origin + '/wallet?payment=cancel&order_id=' + id);
  for (const override of [{ checkoutUrl: 'https://example.invalid' }, { sandbox: false },
    { amount: '2001.00' }, { currency: 'USD' }, { orderId: '../' }, { hash: '' }]) {
    assert.equal(checkoutForm({ ...order, ...override }, '2000', origin), null);
  }
});

test('status reads recover from network failure and delayed credit', async () => {
  let reads = 0;
  const result = await run(() => {
    if (++reads === 1) throw new Error();
    return response(reads === 2 ? 'pending' : 'paid');
  });
  assert.equal(reads, 3);
  assert.deepEqual(result, { status: 'paid', orderId: id, amount: 2000, newBalance: null });
});

test('only matching backend evidence resolves a terminal state', async () => {
  for (const status of ['failed', 'cancelled', 'paid']) assert.equal((await run(() => response(status))).status, status);
  assert.equal(await run(() => response('paid', 'other')), null);
  assert.equal(await run(() => response('unexpected')), null);
  assert.equal(await run(() => ({ data: { ...response('paid').data, success: false } })), null);
});

test('timeouts, aborted checks and inaccessible orders stay unresolved', async () => {
  let reads = 0;
  assert.equal(await run(() => { reads++; return response('pending'); }), null);
  assert.equal(reads, 20);
  const controller = new AbortController();
  assert.equal(await verifyOrder(id, () => { controller.abort(); return response('paid'); }, controller.signal), null);
  assert.equal(await run(() => { throw { response: { status: 404 } }; }), null);
});
