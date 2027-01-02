import test from 'node:test';
import assert from 'node:assert/strict';
import { receiptBooking, matchReceipt } from '../src/customer/features/payment/models/receipt.js';

const id = '11223344-aaaa-4444-9999-123456789abc';
const date = '2026-12-21T12:00:00Z';
const row = {
  id, booking_type: 'SOLO', is_organizer: true, status: 'CONFIRMED', payment_status: 'COMPLETED',
  viewer_payment_status: 'SUCCESS', payment_method: 'WALLET', total_amount: '2100.05',
  transaction_id: 'BK-' + id, payment_date: date,
};
const entry = { id: 'ledger', type: 'debit', bookingId: id, referenceId: row.transaction_id,
  status: 'success', amount: 2100.05, createdAt: date };
const extract = changes => receiptBooking({ ...row, ...changes }, id);

test('card refund requires a matching card payment and completion evidence', () => {
  const pending = { id: 'refund-card', destination: 'ORIGINAL_PAYMENT_METHOD', currency: 'LKR',
    amount: '2100.05', status: 'REFUND_PENDING' };
  const cancelled = { status: 'CANCELLED', paid_refund: pending };
  assert.equal(extract(cancelled).refund, null);
  const card = { ...cancelled, payment_method: 'PAYHERE' };
  assert.equal(extract(card).refund.status, 'REFUND_PENDING');
  const processed = { ...pending, status: 'REFUND_PROCESSED' };
  assert.equal(extract({ ...card, paid_refund: processed }).refund, null);
  assert.equal(extract({ ...card, paid_refund: { ...processed, refunded_at: date } }).refund.credited, date);
  assert.equal(extract({ ...card, paid_refund: { ...pending, amount: '2100.04' } }).refund, null);
});

test('receipt requires an owned, paid and settled booking', () => {
  for (const change of [{ id: 'other' }, { is_organizer: false }, { status: 'PENDING' },
    { payment_status: 'PENDING' }, { viewer_payment_status: null }, { total_amount: 0 },
    { payment_method: 'UNKNOWN' }, { booking_type: 'OTHER' }]) assert.equal(extract(change), null);
  assert.equal(extract({ status: 'COMPLETED' }).amount, 210005);
});

test('one matching successful customer debit is required', () => {
  for (const change of [{ bookingId: null }, { referenceId: 'wrong' }, { amount: 2100.04 },
    { status: 'pending' }, { type: 'credit' }, { id: 'card-123' }]) {
    assert.equal(matchReceipt(extract(), [{ ...entry, ...change }]), null);
  }
  assert.equal(matchReceipt(extract(), []), null);
  assert.equal(matchReceipt(extract(), [entry, entry]), null);
  assert.equal(matchReceipt(extract(), [entry]).reference, entry.referenceId);
});

test('missing optional fields are not invented', () => {
  const data = extract({ payment_date: null });
  assert.equal(matchReceipt(data, [entry]).paid, null);
  assert.equal(data.pod, null);
  assert.equal(matchReceipt(extract({ transaction_id: null }), [{ ...entry, referenceId: null }]).reference, null);
  assert.equal(matchReceipt(extract({ transaction_id: null }), [{ ...entry, referenceId: id }]).reference, null);
});

test('card receipt matches the viewer payment timestamp, not a Wallet debit', () => {
  const booking = extract({ payment_method: 'PAYHERE', transaction_id: 'gateway' });
  const card = { ...entry, id: 'card-123', referenceId: 'order' };
  assert.equal(matchReceipt(booking, [entry]), null);
  assert.equal(matchReceipt(booking, [{ ...card, createdAt: null }]), null);
  assert.equal(matchReceipt(booking, [card]).reference, 'gateway');
});

test('group evidence uses only the viewer share and strips unrelated fields', () => {
  const group = { booking_type: 'SHARED', is_organizer: false, viewer_share: '500.00' };
  const receipt = extract(group);
  assert.equal(receipt.amount, 50000);
  assert.equal(matchReceipt(receipt, [entry]), null);
  assert.equal(extract({ ...group, viewer_share: null }), null);
  assert.deepEqual(extract({ ...group, participants: [{}], total_amount: 999999, access_passcode: 'excluded',
    passcode: 'excluded', wallet: {} }), receipt);
  assert.deepEqual(matchReceipt(receipt, [{ ...entry, amount: 500, balanceAfter: 900 }]), receipt);
});

test('only cancelled payments with confirmed matching Wallet credit display a refund', () => {
  const refund = { id: 'refund-1', destination: 'FITPOD_WALLET', currency: 'LKR', amount: '2100.05', credited_at: date };
  const cancelled = { status: 'CANCELLED', paid_refund: refund };
  assert.equal(extract({ paid_refund: refund }).refund, null);
  assert.equal(extract({ status: 'CANCELLED', paid_cancellation: refund }).refund, null);
  for (const change of [{ amount: 1 }, { destination: 'BANK' }, { currency: 'USD' }, { credited_at: null }, { id: null }]) {
    assert.equal(extract({ ...cancelled, paid_refund: { ...refund, ...change } }).refund, null);
  }
  assert.deepEqual(extract(cancelled).refund, { reference: 'refund-1', credited: date, amount: 210005 });
});
