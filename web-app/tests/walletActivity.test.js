import test from 'node:test';
import assert from 'node:assert/strict';
import { walletBalance, activity, filterActivity, verifiedTopup } from '../src/customer/features/wallet/models/activity.js';

const row = { id: 'ledger', type: 'credit', amount: 50, status: 'success',
  createdAt: '2026-01-03T12:00:00', referenceId: 'Refund-42', title: 'Booking cancellation refund' };
const rows = activity([row, { ...row, id: 'card-123', type: 'debit', status: 'pending',
  title: 'Card payment', bookingId: 'Booking-5', referenceId: null, createdAt: null }]);
const filter = options => filterActivity(rows, { search: '', type: 'all', status: 'all', ...options });

test('unavailable and malformed balances stay distinct from verified zero', () => {
  for (const balance of [undefined, null, '', ' ', false, [], {}, Infinity, -1, '0x10']) {
    assert.equal(walletBalance({ balance }), null);
  }
  assert.equal(walletBalance({ balance: '0.00' }), 0);
  assert.equal(walletBalance({ balance: 12.5, currency: 'USD' }), null);
  assert.equal(rows[0].balanceAfter, null);
});

test('history distinguishes malformed, empty and capped results', () => {
  assert.equal(activity(null), null);
  assert.equal(activity([row, row]), null);
  assert.deepEqual(activity([]), []);
  assert.equal(activity(Array.from({ length: 101 }, (_, i) => ({ ...row, id: String(i) }))).length, 100);
});

test('refunds remain credits and direct card orders never count as Wallet debits', () => {
  assert.deepEqual(filter({ type: 'credit' }), [rows[0]]);
  assert.deepEqual(filter({ type: 'refund' }), [rows[0]]);
  assert.deepEqual(filter({ type: 'card' }), [rows[1]]);
  assert.deepEqual(filter({ type: 'debit' }), []);
});

test('reference, booking, status and inclusive local dates filter the available history', () => {
  assert.deepEqual(filter({ search: 'refund-42', from: '2026-01-03', to: '2026-01-03' }), [rows[0]]);
  assert.deepEqual(filter({ search: 'BOOKING-5', status: 'pending' }), [rows[1]]);
  assert.deepEqual(filter({ from: '2026-01-04' }), []);
});

test('unexpected payment and activity properties are discarded', () => {
  const [entry] = activity([{ ...row, passcode: 'fixture', extra: {} }]);
  assert.deepEqual(entry, rows[0]);
  const paid = { creditConfirmed:true, verification:'credited', transactionId:'ledger', orderId: 'one', status: 'paid', amount: 50, extra: {}, passcode: 'fixture' };
  assert.deepEqual(verifiedTopup(paid, 'one'), { orderId: 'one', status: 'paid', amount: 50, newBalance: null });
  assert.equal(verifiedTopup(paid, 'two'), null);
  assert.equal(verifiedTopup({ ...paid, amount: null }, 'one'), null);
  assert.equal(verifiedTopup({ orderId: 'one', status: 'pending' }, 'one').status, 'pending');
});
