import test from 'node:test';
import assert from 'node:assert/strict';
import { buildCalendar, buildDaySchedule } from '../src/admin/features/booking-management/models/bookingCalendar.js';
import {
  MINUTE, dateKey, formatTimestamp, localTimestamp, sessionDuration, timestamp,
} from '../src/admin/features/booking-management/models/bookingDates.js';
import {
  bookingStatuses, bookingSummary, bookingTypes, createMockSchedule, lookup, participantCollections,
  paymentStatuses, schedulingSettings, statusDisplay,
} from '../src/admin/features/booking-management/models/bookingModel.js';
import {
  bookingDateRange, createBookingCsv, defaultFilters, defaultSort, escapeCsvCell,
  filterBookings, paginateBookings, sortBookings,
} from '../src/admin/features/booking-management/models/bookingQueries.js';

const date = '2026-12-12';
const at = (time) => localTimestamp(date, time);
const now = at('10:00');

function booking(id, overrides = {}) {
  return {
    id, customerName: 'Amara Fernando', customerEmail: 'amara@example.com', bookingType: 'SOLO',
    createdAt: '2026-12-11T19:00:31Z', sessionStart: at('12:00'), sessionEnd: at('13:00'),
    totalAmount: 2400, participantCount: 1, status: 'CONFIRMED', paymentStatus: 'COMPLETED',
    paymentMethod: 'WALLET', ...overrides,
  };
}

test('booking status and payment status keep independent labels and tones', () => {
  const mapped = (values) => Object.fromEntries(Object.keys(values).map((key) => [key, statusDisplay(values, key)]));
  assert.deepEqual(mapped(bookingStatuses), {
    PENDING: { label: 'Pending', tone: 'amber' },
    CONFIRMED: { label: 'Confirmed', tone: 'lime' },
    COMPLETED: { label: 'Completed', tone: 'green' },
    CANCELLED: { label: 'Cancelled', tone: 'red' },
    EXPIRED: { label: 'Expired', tone: 'red' },
  });
  assert.deepEqual(mapped(paymentStatuses), {
    PENDING: { label: 'Pending', tone: 'amber' },
    SUCCESS: { label: 'Paid', tone: 'lime' },
    COMPLETED: { label: 'Paid', tone: 'lime' },
    PARTIAL: { label: 'Partially paid', tone: 'yellow' },
    FAILED: { label: 'Failed', tone: 'red' },
    CANCELLED: { label: 'Cancelled', tone: 'grey' },
    EXPIRED: { label: 'Expired', tone: 'grey' },
  });
  assert.equal(lookup(bookingTypes, 'SOLO'), 'Individual');
  assert.equal(lookup(bookingTypes, 'SHARED'), 'Group');
  assert.equal(lookup(bookingTypes, null), 'Unavailable');
  assert.deepEqual(statusDisplay(paymentStatuses, null), { label: 'Unavailable', tone: 'grey' });
  for (const invalid of ['refund_requested', 'toString', '__proto__']) {
    assert.deepEqual(statusDisplay(paymentStatuses, invalid), { label: 'Unknown', tone: 'grey' });
  }
});

test('Colombo midnight and exact timestamps are independent of the host timezone', () => {
  assert.equal(dateKey('2026-12-11T18:29:59Z'), '2026-12-11');
  assert.equal(dateKey('2026-12-11T18:30:00Z'), date);
  assert.equal(dateKey('2026-12-12T00:00:00+05:30'), date);
  assert.equal(at('04:00'), Date.parse('2026-12-11T22:30:00Z'));
  assert.equal(formatTimestamp('2026-12-11T19:00:31Z'), '12 Dec 2026 at 00:30:31');
  assert.equal(formatTimestamp('2026-12-11T19:00:31.124Z'), '12 Dec 2026 at 00:30:31.124');
  assert.equal(formatTimestamp(null), 'Unavailable');
  assert.ok(Number.isNaN(timestamp('2026-12-12T04:00')));
  assert.equal(sessionDuration(at('05:00'), at('06:30')), '90 min');
});

test('date presets honor Colombo calendar boundaries and custom input is validated', () => {
  const earlyMorning = '2026-12-11T18:30:00Z';
  const range = (dateRange, startDate, endDate) => bookingDateRange({ dateRange, startDate, endDate }, earlyMorning);
  assert.deepEqual(range('today'), { start: date, end: date });
  assert.deepEqual(range('yesterday'), { start: '2026-12-11', end: '2026-12-11' });
  assert.deepEqual(range('week'), { start: '2026-12-07', end: '2026-12-13' });
  assert.deepEqual(range('month'), { start: '2026-12-01', end: '2026-12-31' });
  assert.deepEqual(range('last30'), { start: '2026-11-13', end: date });
  assert.deepEqual(range('custom', date, date), { start: date, end: date });
  assert.ok(range('custom', date, '2026-12-10').error);
  assert.ok(range('custom', '', date).error);
  assert.ok(range('custom', '2026-02-30', date).error);
});

test('search, date type, booking status, type, payment status and method combine with AND', () => {
  const group = {
    bookingType: 'SHARED', status: 'PENDING', paymentStatus: 'PARTIAL', paymentMethod: 'PAYHERE',
  };
  const matches = booking('FP-A', group);
  const records = [
    matches,
    booking('FP-B', { ...group, bookingType: 'SOLO' }),
    booking('FP-C', { ...group, status: 'CANCELLED' }),
    booking('FP-D', { ...group, paymentStatus: 'PENDING' }),
    booking('FP-E', { ...group, paymentMethod: 'WALLET' }),
    booking('FP-F', { ...group, customerEmail: null }),
    booking('FP-G', { ...group, createdAt: '2026-12-11T18:29:59Z' }),
  ];
  const filters = { ...defaultFilters, ...group, search: ' AMARA@ ', dateRange: 'today' };
  const query = (filters) => filterBookings(records, filters, bookingDateRange(filters, now));
  assert.deepEqual(query(filters), [matches]);
  assert.deepEqual(query({ ...filters, dateType: 'sessionStart' }).map(({ id }) => id), ['FP-A', 'FP-G']);
  assert.deepEqual(query({ ...defaultFilters, search: 'fp-a' }), [matches]);
  assert.equal(query({ ...defaultFilters, search: 'Fernando' }).length, records.length);
  assert.deepEqual(query({ ...filters, dateRange: 'custom' }), []);
});

test('sorting supports each sortable column, puts missing values last, and paginates without mutating rows', () => {
  const a = booking('A', { createdAt: at('08:00'), sessionStart: at('18:00'), totalAmount: 7200 });
  const b = booking('B', { createdAt: at('09:00'), sessionStart: at('16:00'), totalAmount: 3600 });
  const c = booking('C', { createdAt: null, sessionStart: null, totalAmount: null });
  const rows = [a, b, c];
  assert.deepEqual(sortBookings(rows, defaultSort), [b, a, c]);
  assert.deepEqual(sortBookings(rows, { field: 'sessionStart', direction: 'asc' }), [b, a, c]);
  assert.deepEqual(sortBookings(rows, { field: 'totalAmount', direction: 'desc' }), [a, b, c]);
  assert.deepEqual(rows, [a, b, c]);
  const all = Array.from({ length: 27 }, (_, index) => booking('FP-' + index));
  assert.deepEqual(paginateBookings(all, 2, 10), { records: all.slice(10, 20), pageNumber: 2, totalPages: 3, first: 11, last: 20 });
  assert.deepEqual(paginateBookings(all, 10, 25), { records: all.slice(25), pageNumber: 2, totalPages: 2, first: 26, last: 27 });
  assert.equal(paginateBookings(all, 1, 50).records.length, 27);
  assert.equal(paginateBookings([], 3, 10).first, 0);
});

test('summary counts only future, confirmed, fully paid bookings as upcoming', () => {
  const records = [
    booking('A'),
    booking('B', { paymentStatus: 'PARTIAL' }),
    booking('C', { sessionStart: now }),
    booking('D', { status: 'COMPLETED', sessionStart: at('04:00') }),
    booking('E', { status: 'PENDING', paymentStatus: 'PENDING' }),
    booking('F', { status: 'CANCELLED' }),
    booking('G', { status: 'EXPIRED' }),
    booking('H', { status: 'UNKNOWN' }),
  ];
  assert.deepEqual(bookingSummary(records, now), { total: 8, upcoming: 1, completed: 1, pending: 1, cancelled: 1, expired: 1 });
});

test('group collections use recorded payments, including known zero and missing amounts', () => {
  assert.deepEqual(participantCollections([{ paidAmount: 10.1 }, { paidAmount: 0.2 }, { paidAmount: 0 }, {}]), {
    total: 10.3, incomplete: true,
  });
  assert.deepEqual(participantCollections([{ paidAmount: 0 }]), { total: 0, incomplete: false });
  assert.equal(participantCollections(null).total, null);
  const { bookings } = createMockSchedule(now);
  const partial = bookings.find(({ paymentStatus }) => paymentStatus === 'PARTIAL');
  assert.equal(partial.participants.filter(({ invitationStatus }) => invitationStatus === 'ACCEPTED').length, 3);
  assert.equal(partial.participants.filter(({ paymentStatus }) => paymentStatus === 'COMPLETED').length, 1);
  assert.equal(participantCollections(partial.participants).total, partial.totalAmount / 3);
  assert.equal(new Set(partial.participants.map(({ id }) => id)).size, 3);
  assert.ok(bookings.every((record) => timestamp(record.createdAt) < timestamp(record.sessionStart)));
});

test('calendar handles overlapping blockers, post-session buffers, and short gaps', () => {
  const bookings = [booking('A', { sessionStart: at('11:00'), sessionEnd: at('12:00') })];
  const maintenance = [{ id: 'M', start: at('11:45'), end: at('12:20') }];
  const schedule = buildDaySchedule(date, { bookings, maintenance, settings: schedulingSettings }, now);
  assert.equal(schedule.bookingCount, 1);
  const find = (kind) => schedule.intervals.find((interval) => interval.kind === kind);
  assert.equal(find('unavailable').end, now);
  const smallGap = schedule.intervals.find(({ start }) => start === now);
  assert.equal(smallGap.kind, 'unavailable');
  assert.equal(smallGap.end, at('11:00'));
  assert.deepEqual([find('cleaning').start, find('cleaning').end], [at('12:00'), at('12:15')]);
  assert.equal(find('available').start, at('12:20'));
  assert.equal(find('available').end, at('23:30'));
  assert.deepEqual(find('available').durations, schedulingSettings.durations);
  const isolated = buildDaySchedule(date, { bookings, maintenance: [] }, at('09:45'));
  assert.deepEqual(isolated.intervals.find(({ start }) => start === at('09:45')).durations, [60]);
  assert.equal(isolated.intervals.find(({ kind, start }) => kind === 'available' && start > at('11:00')).start, at('12:15'));
});

test('calendar excludes cancelled, expired, and stale pending records and buffers', () => {
  const ignored = ['CANCELLED', 'EXPIRED', 'PENDING'].map((status) => booking(status, {
    status, holdExpiresAt: now,
  }));
  const schedule = buildDaySchedule(date, { bookings: ignored, maintenance: [] }, now);
  assert.equal(schedule.bookingCount, 0);
  assert.deepEqual(schedule.intervals.map(({ kind }) => kind), ['unavailable', 'available']);
  const active = booking('hold', { status: 'PENDING', holdExpiresAt: now + MINUTE });
  const day = buildDaySchedule(date, { bookings: [active, ...ignored], maintenance: [] }, now);
  assert.equal(day.bookingCount, 1);
  assert.deepEqual(day.intervals.map(({ kind }) => kind), ['unavailable', 'available', 'hold', 'cleaning', 'available']);
  const completed = booking('completed', { status: 'COMPLETED', sessionStart: at('07:00'), sessionEnd: at('08:00') });
  const week = buildCalendar(date, 'week', { bookings: [completed], maintenance: [] }, now);
  assert.equal(week[0].date, '2026-12-07');
  assert.equal(week[6].date, '2026-12-13');
  assert.ok(week[5].intervals.some(({ kind }) => kind === 'completed'));
  assert.ok(week[0].intervals.every(({ kind }) => kind !== 'available'));
});

test('CSV quotes fields, neutralizes formula prefixes, and exports all supplied mock rows', () => {
  assert.equal(escapeCsvCell('A, "B"\r\nC'), '"A, ""B""\r\nC"');
  for (const field of ['=1+1', '+1', '-1', '@SUM(1)', '   =1', '\ttext', '\rtext', '\ntext', '＝1', '\u0000=1']) {
    assert.equal(escapeCsvCell(field), `"'${field}"`);
  }
  const records = Array.from({ length: 25 }, (_, index) => booking('FP-' + index, {
    customerName: 'Perera, "Nimal"', customerEmail: 'sensitive@example.com',
    accessPass: { code: 'SENSITIVE-CODE' },
  }));
  const csv = createBookingCsv(records);
  assert.equal(csv.trimEnd().split('\r\n').length, 26);
  assert.match(csv, /"Mock data","FP-24","Perera, ""Nimal""","12 Dec 2026 at 00:30:31"/);
  assert.match(csv, /"Individual","1","2400","Confirmed","Paid","FitPod Wallet"/);
  assert.doesNotMatch(csv, /sensitive@example\.com|SENSITIVE-CODE/);
});
