import test from 'node:test';
import assert from 'node:assert/strict';
import { cancellation, cancellationConfirmed, validId, accessStatus, money } from '../src/customer/features/bookings/models/booking.js';
import { filterHistory, historyCounts, DEFAULT_HISTORY_FILTERS, bookingDateKey, validDateRange } from '../src/customer/features/bookings/models/bookingHistory.js';

const server_now = '2026-12-20T19:00:00Z';
const deadline = '2026-12-20T19:01:00Z';
const credit = { amount: '250.75', currency: 'LKR', destination: 'FITPOD_WALLET' };
const paid = {
  id: '91cdf755-c056-47cd-876d-4b45dbf39ea6', is_organizer: true, status: 'CONFIRMED',
  payment_status: 'COMPLETED', booking_type: 'SHARED', server_now, start_time: deadline,
  paid_cancellation: { server_now, deadline, expected_refund: credit, refund_processing: 'WALLET_CREDIT_ON_CONFIRM' },
};

test('Colombo filters match native session and creation dates, including ended paid sessions', () => {
  const now = Date.parse(server_now);
  const ended = { ...paid, start_time: '2026-12-20T13:00Z', end_time: '2026-12-20T14:00Z', created_at: '2026-12-01T10:00Z' };
  const rows = [ended, paid, { ...paid, status: 'CANCELLED' }];
  assert.equal(bookingDateKey(server_now), '2026-12-21');
  assert.deepEqual(historyCounts(rows, now), { total: 3, upcoming: 1, completed: 1, cancelled: 1 });
  assert.deepEqual(filterHistory(rows, { ...DEFAULT_HISTORY_FILTERS, period: 'today', status: 'upcoming' }, now), [paid]);
  assert.deepEqual(filterHistory(rows, { ...DEFAULT_HISTORY_FILTERS, status: 'COMPLETED' }, now), [ended]);
  assert.deepEqual(filterHistory(rows, { ...DEFAULT_HISTORY_FILTERS, mode: 'booked', period: 'custom', from: '2026-12-01', to: '2026-12-02' }, now), [ended]);
  assert.equal(validDateRange('2026-02-30','2026-03-01'), false);
});

test('only active organizer previews allow paid cancellation, even on a shared booking', () => {
  assert.equal(cancellation(paid, null, 59999).remaining, 1);
  assert.equal(cancellation(paid, null, 60000), null);
  for (const change of [{ is_organizer: false }, { status: 'CANCELLED' }, { payment_status: 'PARTIAL' },
    { paid_cancellation: null }, { paid_cancellation: { ...paid.paid_cancellation, expected_refund: { ...credit, destination: 'CARD' } } }]) {
    assert.equal(cancellation({ ...paid, ...change }, null, 0), null);
  }
});

test('paid response must provide matching wallet credit evidence for this booking', () => {
  const action = cancellation(paid, null, 0);
  const result = { status: 'CANCELLED', booking_id: paid.id, payment_status: 'COMPLETED', refund_processing: 'CREDITED',
    refund: { ...credit, credited_at: server_now, id: 'credit-reference' } };
  assert.equal(cancellationConfirmed(paid.id, action, result), true);
  assert.equal(cancellationConfirmed('different', action, result), false);
  assert.equal(cancellationConfirmed(paid.id, action, { ...result, refund: null }), false);
  assert.equal(cancellationConfirmed(paid.id, action, { ...result, refund: { ...result.refund, amount: '500' } }), false);
});

test('unpaid hold cancellation excludes shared holds, PayHere verification and expired holds', () => {
  const hold = { ...paid, status: 'PENDING', payment_status: 'PENDING', booking_type: 'SOLO', hold_expires_at: deadline };
  assert.equal(cancellation(hold, hold, 1000).paid, false);
  assert.equal(cancellation(hold, null, 1000), null);
  assert.equal(cancellation(hold, { ...hold, payhere_order_id: 'order' }, 0), null);
  assert.equal(cancellation({ ...hold, booking_type: 'SHARED' }, hold, 0), null);
  assert.equal(cancellation(hold, hold, 60000), null);
});

test('access ends at expiry or revocation and unavailable amounts never default to zero', () => {
  const b = { ...paid, access_passcode: '123456', access_passcode_status: 'ACTIVE', passcode_valid_from: server_now, passcode_valid_until: deadline };
  assert.equal(accessStatus(b, Date.parse(server_now)), 'ACTIVE');
  assert.equal(accessStatus(b, Date.parse(deadline)), 'EXPIRED');
  assert.equal(accessStatus({ ...b, status: 'CANCELLED' }, Date.parse(server_now)), 'UNAVAILABLE');
  assert.equal(money(null), '—');
  assert.equal(validId('../my'), false);
});
