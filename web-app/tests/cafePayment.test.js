// Mocked customer adapter and UI decision tests only. No settlement or backend tests.
import test from 'node:test';
import assert from 'node:assert/strict';
import disabled, { createCafeAdapter, paymentEvidence } from '../src/customer/features/payment/services/cafePaymentAdapter.js';
import { cafeReturnId, paymentPath, unchangedOrder } from '../src/customer/features/payment/models/cafeCheckout.js';

const uuid = n => '11223344-aaaa-4444-9999-123456789ab' + n;
const id = uuid(1);
const base = { orderId: id, orderStatus: 'pending', totalAmount: '200.00', currency: 'LKR',
  paymentMethod: 'wallet', paymentStatus: 'UNPAID', canPayWallet: true, paymentVersion: uuid(2) };
const payment = { paymentId: uuid(3), walletTransactionId: uuid(4), method: 'WALLET',
  currency: 'LKR', amount: 200, paidAt: '2026-12-22T12:00:00Z' };
const paid = { ...base, canPayWallet: false, paymentStatus: 'PAID', payment };
const rejected = { ...paid, orderStatus: 'rejected' };
const refund = { refundId: uuid(5), originalPaymentId: payment.paymentId, destination: 'FITPOD_WALLET',
  reason: 'STAFF_REJECTED', status: 'CREDITED', amount: 200, currency: 'LKR',
  walletTransactionId: uuid(6), creditedAt: '2026-12-22T12:01:00Z' };
const evidence = (data, intent) => paymentEvidence({ success: true, data }, id, intent);
const signal = new AbortController().signal;

test('default adapter stays disabled even for valid checkout input', async () => {
  assert.equal(disabled.available, false);
  assert.deepEqual(await disabled.snapshot(id, signal), { state: 'disabled' });
  await assert.rejects(disabled.submit({ id, version: uuid(2), state: 'ready' }, uuid(8), signal));
});

test('order creation, selection, conflicting status and incomplete payment evidence cannot prove payment', () => {
  assert.equal(evidence(base).state, 'eligible');
  for (const patch of [{ orderId: uuid(0) }, { payment: null }, { paymentMethod: 'online' },
    { totalAmount: 199 }, { paymentStatus: 'UNPAID' }, { canPayWallet: true },
    { payment: { ...payment, paidAt: null } }, { payment: { ...payment, walletTransactionId: null } }]) {
    assert.deepEqual(evidence({ ...paid, ...patch }), { state: 'unavailable' });
  }
  assert.equal(evidence({ ...base, orderStatus: 'rejected' }).state, 'closed');
});

test('only matching, confirmed wallet credit enables refund display', () => {
  assert.equal(evidence(rejected).credit, undefined);
  const credited = { ...rejected, paymentStatus: 'REFUNDED', refund };
  assert.equal(evidence(credited).credit, 20000);
  assert.equal(evidence({ ...rejected, paymentStatus: 'REFUND_PENDING', refund: { ...refund,
    status: 'PENDING', walletTransactionId: null, creditedAt: null } }).state, 'refunding');
  for (const patch of [{ originalPaymentId: id }, { amount: 0 }, { amount: 201 }, { currency: 'USD' },
    { walletTransactionId: uuid(4) }, { destination: 'other' }, { creditedAt: null }, { status: 'PENDING' }]) {
    assert.equal(evidence({ ...credited, refund: { ...refund, ...patch } }).credit, undefined);
  }
});

test('unknown fields never reach checkout or receipt state', () => {
  const extra = { notes: 'excluded', otherParticipant: {}, access_passcode: 'excluded' };
  assert.deepEqual(evidence({ ...paid, ...extra, payment: { ...payment, ...extra } }), {
    id, amount: 20000, orderStatus: 'pending', state: 'paid', paymentId: uuid(3), debitId: uuid(4),
    paidAt: Date.parse(payment.paidAt),
  });
});

test('unresolved intent requires matching definitive non-settlement or confirmed payment', () => {
  const key = uuid(7);
  assert.equal(evidence(base, key).state, 'unresolved');
  assert.equal(evidence({ ...base, intent: { key: id, outcome: 'NOT_SETTLED' } }, key).state, 'unresolved');
  assert.equal(evidence({ ...base, intent: { key, outcome: 'NOT_SETTLED' } }, key).state, 'eligible');
  assert.equal(evidence(paid, key).state, 'paid');
});

test('wallet unknown, zero, short and changed snapshot remain distinct', async () => {
  const check = balance => createCafeAdapter({ read: async () => ({ success: true, data: base }),
    readBalance: async () => ({ success: true, data: { balance, currency: 'LKR' } }) }).snapshot(id, signal);
  assert.equal((await check(null)).balance, null);
  assert.equal((await check(0)).balance, 0);
  assert.equal((await check(5)).state, 'short');
  const ready = await check(200);
  assert.equal(unchangedOrder(ready, await check(200)), true);
  for (const patch of [{ amount: 1 }, { version: id }, { balance: 50000 }, { state: 'short' }]) {
    assert.equal(unchangedOrder(ready, { ...ready, ...patch }), false);
  }
});

test('return context accepts only a single validated order with no booking conflict', () => {
  const parse = q => cafeReturnId(new URLSearchParams(q));
  assert.equal(parse('cafeOrderId=' + id), id);
  assert.equal(paymentPath(id), '/customer/cafe/orders/' + id + '/payment');
  for (const extra of ['&bookingId=' + uuid(2), '&cafeOrderId=' + uuid(2), '/redirect']) {
    assert.equal(parse('cafeOrderId=' + id + extra), null);
  }
  assert.equal(paymentPath('https://example.invalid'), null);
});
