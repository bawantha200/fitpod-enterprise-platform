import test from 'node:test';
import assert from 'node:assert/strict';
import { filterHistory, paymentHistory } from '../src/customer/features/payment/models/history.js';
import { price } from '../src/customer/features/payment/models/checkout.js';

const bookingId = '11223344-aaaa-4444-9999-123456789abc';
const entry = { id: 'row', bookingId, referenceId: 'BK-' + bookingId, type: 'debit',
  createdAt: '2026-12-21T01:00:00Z', amount: '100.50', status: 'success' };
const credit = { ...entry, bookingId: null, referenceId: 'WT-261221-ABCDEF', type: 'credit', title: 'Wallet top-up' };
const refund = { ...credit, referenceId: bookingId, title: 'Booking cancellation refund' };
const select = (base, patch = {}) => paymentHistory([{ ...base, ...patch }]);
const filters = { from: '', to: '', status: '', search: '' };

test('only recognize top-ups with both the ledger description and a web or mobile merchant order', () => {
  for (const prefix of ['WT', 'WB']) {
    const [item] = select(credit, { referenceId: prefix + '-261221-ABCDEF' });
    assert.equal(item.kind, 'Wallet top-up');
    assert.equal(item.booking, null);
  }
  for (const patch of [{ referenceId: null }, { title: 'Adjustment' }, { bookingId }, { type: 'debit' },
    { referenceId: bookingId }, { referenceId: 'WB-261221-ABCDEF/other' }]) assert.deepEqual(select(credit, patch), []);
});

test('booking debits require a booking UUID and distinguish direct card and Wallet payments', () => {
  assert.equal(select(entry)[0].kind, 'Wallet booking');
  assert.equal(select(entry, { id: 'card-order' })[0].kind, 'Card booking');
  for (const value of [null, undefined, 'unrelated', [bookingId], bookingId + '/other']) {
    assert.deepEqual(select(entry, { bookingId: value }), []);
  }
  const groupRef = 'GB-' + bookingId + '-22334455-aaaa-4444-9999-123456789abc';
  assert.equal(select(entry, { referenceId: groupRef })[0].reference, groupRef);
});

test('confirmed cancellation credits use the ledger booking association without inventing a reference', () => {
  const [item] = select(refund);
  assert.equal(item.kind, 'Booking refund');
  assert.equal(item.booking, bookingId);
  assert.equal(item.reference, null);
  for (const patch of [{ amount: null }, { amount: 0 }, { status: 'pending' }, { status: 'failed' },
    { referenceId: null }, { createdAt: null }, { type: 'debit' }, { title: 'Refund preview' }]) {
    assert.deepEqual(select(refund, patch), []);
  }
});

test('project only allowed fields, omit unknown text and preserve unavailable values', () => {
  const [item] = select(entry, { extra: 'ignored', title: 'hidden', amount: null, status: 'unknown',
    referenceId: 'other', createdAt: 'invalid', nested: { participant: true } });
  assert.deepEqual(item, { kind: 'Wallet booking', booking: bookingId, reference: null,
    amount: null, time: null, status: null });
  assert.equal(price(item.amount), 'Unavailable');
  assert.equal(select(entry)[0].amount, 10050);
  assert.equal(select(entry, { referenceId: bookingId })[0].reference, null);
});

test('empty, invalid and truncated histories remain distinct', () => {
  assert.deepEqual(paymentHistory([]), []);
  for (const rows of [null, {}, [null], [entry, entry], [{}]]) assert.equal(paymentHistory(rows), null);
  const rows = Array.from({ length: 100 }, (_, i) => ({ ...entry, id: String(i), bookingId: null }));
  assert.deepEqual(paymentHistory([...rows, credit]), []);
});

test('inclusive local dates, references, booking IDs and reported statuses combine', () => {
  const date = new Date(2026, 11, 21, 23, 59, 59, 999);
  const [item] = select(entry, { createdAt: date.toISOString() });
  const records = [item, ...select(credit, { createdAt: null })];
  const day = { ...filters, from: '2026-12-21', to: '2026-12-21' };
  assert.deepEqual(filterHistory(records, { ...day, search: 'bk-', status: 'success' }), [item]);
  assert.deepEqual(filterHistory(records, { ...filters, search: 'AAAA' }), [item]);
  assert.deepEqual(filterHistory(records, { ...day, status: 'pending' }), []);
  assert.deepEqual(filterHistory(records, { ...filters, from: '2026-12-22' }), []);
});
