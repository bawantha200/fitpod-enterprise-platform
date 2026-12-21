import assert from 'node:assert/strict';
import test from 'node:test';
import { calendarDays, createAdminBookingApi, reservationQuery } from '../src/admin/features/booking-management/services/adminBookingApi.js';
import { defaultFilters } from '../src/admin/features/booking-management/models/bookingQueries.js';
import { formatMoney } from '../src/admin/features/booking-management/models/bookingModel.js';

test('server-side filters preserve Colombo dates and omit unused filters', () => {
  const beforeMidnight = Date.parse('2099-12-12T18:29:00Z');
  const filters = { ...defaultFilters, search: '  Fixture  ', dateType: 'sessionStart', dateRange: 'today',
    status: 'CONFIRMED', bookingType: 'SHARED', paymentStatus: 'COMPLETED', paymentMethod: 'WALLET' };
  assert.deepEqual(reservationQuery(filters, { field: 'totalAmount', direction: 'asc' }, 2, 25, beforeMidnight), {
    params: { sort: 'totalAmount', direction: 'asc', page: 2, pageSize: 25, q: 'Fixture', dateType: 'sessionStart',
      from: '2099-12-12', to: '2099-12-12', status: 'CONFIRMED', bookingType: 'SHARED', paymentStatus: 'COMPLETED', paymentMethod: 'WALLET' },
  });
  const sort = { field: 'createdAt', direction: 'desc' };
  assert.deepEqual(reservationQuery(defaultFilters, sort, 1, 10, beforeMidnight).params, {
    sort: 'createdAt', direction: 'desc', page: 1, pageSize: 10,
  });
  assert.match(reservationQuery({ ...filters, dateRange: 'custom' }, sort, 1, 10, beforeMidnight).error, /valid start and end/);
  assert.match(formatMoney('2400.01'), /2,?400\.01/);
  assert.equal(formatMoney(null), 'Unavailable');
});

test('all six reports use the Admin request interface and download the backend Blob', async () => {
  const routes = [];
  const signal = new AbortController().signal;
  const blob = new Blob(['backend csv'], { type: 'text/csv' });
  const api = createAdminBookingApi(async options => {
    routes.push(options);
    if (options.responseType) return { data: blob, headers: new Headers({ 'Content-Disposition': 'attachment; filename="server-report.csv"' }) };
    return { data: { success: true, data: { totalBookings: 7 } } };
  });
  const range = { dateType: 'createdAt', from: '2099-12-12', to: '2099-12-12' };
  assert.equal((await api.summary({}, signal)).total, 7);
  await api.reservations({ q: 'Fixture' }, signal);
  await api.details({ id: 'abc' }, signal);
  await api.calendar({ podId: 'pod', date: range.from, view: 'week' }, signal);
  await api.preview(range, signal);
  assert.deepEqual(await api.download(range, signal), { blob, filename: 'server-report.csv' });
  assert.deepEqual(routes.map(route => route.path), ['/bookings/summary', '/bookings', '/bookings/abc', '/bookings/calendar', '/bookings/export/preview', '/bookings/export.csv']);
  assert.ok(routes.every(route => route.signal === signal));
  assert.deepEqual(routes.at(-1).params, range);
  assert.equal(routes.at(-1).responseType, 'blob');
  await assert.rejects(createAdminBookingApi(async () => ({ data: { success: false } })).summary({}), /Invalid booking response/);
  await assert.rejects(createAdminBookingApi(async () => ({ data: new Blob(['html'], { type: 'text/html' }) })).download(range), /Invalid booking export/);
});

test('calendar adaptation keeps backend occupancy, cleaning, and slot durations independent', () => {
  const startTime = '2099-12-12T03:00:00Z';
  const endTime = '2099-12-12T04:00:00Z';
  const [day] = calendarDays({ days: [{ date: '2099-12-12',
    events: [{ id: 'hold', status: 'PENDING', effectiveState: 'ELAPSED_HOLD', sessionStart: startTime, sessionEnd: endTime }],
    cleaningWindows: [{ startTime, endTime, description: 'Cleaning' }],
    changeoverBuffers: [{ startTime, endTime }], unavailableIntervals: [{ startTime, endTime }],
    availableSlots: [60, 90].map(durationMinutes => ({ durationMinutes, slots: [{ startTime, endTime }] })),
  }] });
  assert.equal(day.bookingCount, 1);
  assert.deepEqual(day.intervals.map(item => item.kind), ['pending', 'cleaning', 'buffer', 'unavailable']);
  assert.equal(day.intervals[0].label, 'Elapsed hold');
  assert.deepEqual(day.slots[0].durations.map(duration => duration.minutes), [60, 90]);
});
