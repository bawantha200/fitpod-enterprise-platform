const assert = require('node:assert/strict');
const test = require('node:test');
const {
  bookingDateKey, DEFAULT_HISTORY_FILTERS, filterHistory, formatCompactDuration, formatSessionRange,
  historyCounts, pickerDate, validDateRange,
} = require('../src/utils/bookingHistory');

const now = Date.parse('2026-12-07T00:10:00+05:30');
const booking = (id, extra = {}) => ({
  id, booking_type: 'SOLO', status: 'CONFIRMED', payment_status: 'COMPLETED',
  start_time: '2026-12-07T08:00:00+05:30', end_time: '2026-12-07T09:00:00+05:30',
  created_at: '2026-12-06T23:59:00+05:30', ...extra,
});
const filter = (records, override) => filterHistory(records, { ...DEFAULT_HISTORY_FILTERS, ...override }, now).map(({ id }) => id);

test('keeps paid upcoming sessions, confirmed records and completion classification distinct', () => {
  const records = [
    booking('future'), booking('unpaid', { payment_status: 'PENDING' }),
    booking('underway', { start_time: '2026-12-07T00:00:00+05:30' }),
    booking('ended', { start_time: '2026-12-06T22:00:00+05:30', end_time: '2026-12-07T00:10:00+05:30' }),
    booking('saved-completed', { status: 'COMPLETED', payment_status: 'PARTIAL' }),
    booking('cancelled', { status: 'CANCELLED' }),
    booking('expired', { status: 'EXPIRED', payment_status: 'PENDING' }),
  ];
  assert.deepEqual(filter(records, { status: 'upcoming' }), ['future']);
  assert.deepEqual(filter(records, { status: 'CONFIRMED' }), ['future', 'unpaid', 'underway', 'ended']);
  assert.deepEqual(filter(records, { status: 'COMPLETED' }), ['saved-completed', 'ended']);
  assert.deepEqual(filter(records, { status: 'EXPIRED' }), ['expired']);
  assert.deepEqual(historyCounts(records, now), { total: 7, upcoming: 1, completed: 2, cancelled: 1 });
  assert.equal(records[4].payment_status, 'PARTIAL');
});

test('pending and expired records remain in the total without becoming cancelled', () => {
  const records = [booking('pending', { status: 'PENDING' }), booking('expired', { status: 'EXPIRED' }), booking('cancelled', { status: 'CANCELLED' })];
  assert.deepEqual(historyCounts(records, now), { total: 3, upcoming: 0, completed: 0, cancelled: 1 });
});

test('combines type, status, and Colombo date filters and excludes missing creation dates only when filtering them', () => {
  const records = [
    booking('match', { booking_type: 'SHARED', created_at: '2026-12-06T18:30:00Z' }),
    booking('previous-day', { booking_type: 'SHARED', created_at: '2026-12-06T18:29:59Z' }),
    booking('missing', { booking_type: 'SHARED', created_at: null }),
    booking('pending', { booking_type: 'SHARED', status: 'PENDING' }), booking('individual'),
  ];
  const combined = { type: 'SHARED', status: 'upcoming', mode: 'booked' };
  assert.deepEqual(filter(records, { ...combined, period: 'today' }), ['match']);
  assert.deepEqual(filter(records, { ...combined, period: 'yesterday' }), ['previous-day']);
  assert.deepEqual(filter(records, { ...combined, period: 'all' }), ['match', 'previous-day', 'missing']);
  assert.deepEqual(filter(records, { ...combined, mode: 'session', period: 'today' }), ['match', 'previous-day', 'missing']);
});

test('uses inclusive civil calendar periods and rejects invalid custom ranges', () => {
  const records = ['2026-11-07', '2026-11-08', '2026-12-01', '2026-12-13', '2026-12-14', '2027-01-01']
    .map((key) => booking(key, { start_time: pickerDate(key).toISOString() }));
  assert.deepEqual(filter(records, { period: 'last30' }), ['2026-12-01', '2026-11-08']);
  assert.deepEqual(filter(records, { period: 'month' }), ['2026-12-14', '2026-12-13', '2026-12-01']);
  assert.deepEqual(filter(records, { period: 'week' }), ['2026-12-13']);
  assert.deepEqual(filter(records, { period: 'custom', from: '2026-12-01', to: '2026-12-13' }), ['2026-12-13', '2026-12-01']);
  assert.equal(validDateRange('2026-02-30', '2026-03-01'), false);
  assert.equal(validDateRange('2026-12-02', '2026-12-01'), false);
  assert.equal(bookingDateKey(pickerDate('2026-12-07')), '2026-12-07');
});

test('formats all compact durations and disambiguates noon and overnight sessions', () => {
  for (const [minutes, label] of [[60, '1h'], [90, '1h 30m'], [120, '2h'], [150, '2h 30m'], [180, '3h']]) {
    assert.equal(formatCompactDuration(now, now + 60000 * minutes), label);
  }
  assert.match(formatSessionRange('2026-12-07T11:30:00+05:30', '2026-12-07T12:30:00+05:30'), /AM.*PM/);
  assert.match(formatSessionRange('2026-12-07T23:30:00+05:30', '2026-12-08T00:30:00+05:30'), /PM.*2026.*AM/);
});
