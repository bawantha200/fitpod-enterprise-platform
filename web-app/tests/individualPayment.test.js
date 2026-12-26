import test from 'node:test';
import assert from 'node:assert/strict';
import { cents, price, bookingEvidence, listEvidence, combine, eligibility, unchanged }
  from '../src/customer/features/payment/models/checkout.js';

const id = '11223344-aaaa-4444-9999-123456789abc';
const row = {
  id, is_organizer: true, booking_type: 'SOLO', total_amount: '2250.75',
  status: 'PENDING', payment_status: 'PENDING', pod_name: 'Test pod',
  start_time: '2026-12-22T12:00:00Z', end_time: '2026-12-22T13:00:00Z',
  hold_expires_at: '2026-12-21T10:05:00Z', server_now: '2026-12-21T10:00:00Z',
};
const read = changes => bookingEvidence({ ...row, ...changes }, id, 100);
const list = changes => listEvidence([{ ...row, ...changes }], id);
const ready = combine(read(), list(), 225075);

test('only an owned individual hold can enter checkout', () => {
  assert.equal(read({ id: 'different' }).state, 'denied');
  assert.equal(read({ is_organizer: false }).state, 'denied');
  assert.equal(read({ booking_type: 'SHARED' }).state, 'unsupported');
  assert.equal(read({ status: 'CANCELLED' }).state, 'closed');
  assert.equal(read({ payment_status: 'COMPLETED' }).state, 'pending');
  assert.equal(read({ payment_status: 'COMPLETED', status: 'CONFIRMED' }).state, 'paid');
});

test('conflicting list and booking or unresolved gateway orders block payment', () => {
  assert.equal(combine(read(), list({ total_amount: '1' }), 100).state, 'unavailable');
  assert.equal(combine(read(), list({ payhere_order_id: 'pending' }), 100).state, 'pending');
  assert.equal(combine(read(), list({ is_organizer: false }), 100).state, 'unavailable');
  assert.equal(read({ viewer_payment_status: 'PENDING' }).state, 'pending');
  assert.equal(read({ viewer_payment_status: 'SUCCESS' }).state, 'pending');
});

test('money is exact in cents and missing funds never appear as zero', () => {
  for (const value of [null, undefined, false, '', ' ', '-1', 0.001, '2e3', Infinity]) assert.equal(cents(value), null);
  assert.equal(cents('2000.01'), 200001);
  assert.equal(price(null), 'Unavailable');
  assert.equal(eligibility(combine(read(), list(), null), 100), 'balance');
  assert.equal(eligibility(combine(read(), list(), 0), 100), 'short');
  assert.equal(eligibility(combine(read(), list(), 225074), 100), 'short');
  assert.equal(eligibility(ready, 100), 'ready');
  assert.equal(read({ total_amount: 0 }).state, 'unavailable');
});

test('server hold time includes request latency and expires at the boundary', () => {
  assert.equal(eligibility(ready, 300099), 'ready');
  assert.equal(eligibility(ready, 300100), 'expired');
  assert.equal(read({ server_now: null }).state, 'unavailable');
  assert.equal(read({ server_now: row.hold_expires_at }).state, 'expired');
});

test('a changed total, balance, slot or expired hold requires a new review', () => {
  assert.ok(unchanged(ready, ready, 101));
  for (const changes of [{ amount: 10 }, { balance: 225076 }, { start: 'changed' }, { deadline: 100 }]) {
    assert.equal(unchanged(ready, { ...ready, ...changes }, 101), false);
  }
});

test('unrelated server fields and credentials are never copied to checkout state', () => {
  const extra = { access_passcode: 'excluded', passcode: 'excluded', customer_id: 'excluded', arbitrary: {} };
  assert.deepEqual(read(extra), read());
  assert.deepEqual(list(extra), list());
});
