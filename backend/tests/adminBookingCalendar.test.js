const { fullPermissions } = require('../src/modules/staff/services/adminPolicy');
const test = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const express = require('express');
const { createAdminBookingCalendarService } = require('../src/modules/booking-reporting/services/adminBookingCalendarService');
const { createAdminBookingController } = require('../src/modules/booking-reporting/controllers/adminBookingController');
const { createAdminBookingRouter } = require('../src/modules/booking-reporting/routes/adminBookingRoutes');
const { getBookingAvailability } = require('../src/modules/booking/services/bookingService');
const { timeline } = require('../src/modules/booking/services/bookingConfigurationResolver');
const { base } = require('./fixtures/bookingTimeline');
const errorMiddleware = require('../src/shared/http/errorMiddleware');

const POD_ID = '11111111-1111-4111-8111-111111111111';
const DATE = '2030-05-13';
const timezone = 'Asia/Colombo';
const iso = (time, date = DATE) => new Date(date + 'T' + time + ':00+05:30').toISOString();
const hours = (open, close) => ({ open_time: open + ':00', close_time: close + ':00' });
const now = new Date(iso('05:45'));
const pod = { id: POD_ID, status: 'AVAILABLE', name: 'Calendar fixture', location: 'Colombo', capacity: 4 };
const settings = {
  timezone, availability_interval_minutes: 15, changeover_duration_minutes: 15,
  hold_duration_minutes: 5, group_booking_expiry_minutes: 10,
};
const durations = [60, 90].map((duration_minutes, index) => ({
  id: `aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa${index + 1}`, duration_minutes, sort_order: index + 1,
  display_label: duration_minutes + ' minutes',
}));
const pricingRules = [{
  id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', rule_name: 'Default', price_per_hour: '2400.00',
  start_time: null, end_time: null, is_default: true, applicable_days: [0, 1, 2, 3, 4, 5, 6],
}];

function dayFixture(date = DATE) {
  const nextDay = new Date(date + 'T00:00:00Z');
  nextDay.setUTCDate(nextDay.getUTCDate() + 1);
  return {
    date, start: iso('00:00', date), end: iso('00:00', nextDay.toISOString().slice(0, 10)),
    operatingHours: [hours('06:00', '12:00')], cleaningWindows: [], scheduleException: null,
  };
}

function reservation(id, overrides = {}) {
  return {
    id, booking_type: 'SOLO', status: 'CONFIRMED', payment_status: 'COMPLETED',
    start_time: iso('07:00'), end_time: iso('08:00'), hold_expires_at: null,
    availabilityDays: [DATE], eventDays: [DATE], customerName: 'Fixture customer', participantCount: 1,
    customerEmail: 'private@example.invalid', accessPass: 'private',
    ...overrides,
  };
}

const window = (id, start, end) => ({
  id, start_time: start + ':00', end_time: end + ':00', startTime: iso(start), endTime: iso(end),
  description: 'Cleaning fixture',
});
const activeHold = reservation('hold', {
  status: 'PENDING', payment_status: 'FAILED', hold_expires_at: iso('05:50'),
});
const elapsedHold = { ...activeHold, hold_expires_at: now.toISOString() };
const snapshot = (overrides = {}) => ({
  pod, settings, durations, pricingRules, asOf: now.toISOString(),
  days: [dayFixture()], bookings: [], ...overrides,
});
const request = { podId: POD_ID, date: DATE };
const withSnapshot = (value) => createAdminBookingCalendarService({ getCalendarSnapshot: async () => value })(request);

test('requests one bounded day or a Monday to Sunday week across year and month boundaries', async () => {
  const calls = [];
  const getCalendar = createAdminBookingCalendarService({
    async getCalendarSnapshot({ startDate, endDate, ...input }) {
      calls.push({ startDate, endDate, ...input });
      const dates = [];
      const date = new Date(startDate + 'T00:00:00Z');
      while (date.toISOString().slice(0, 10) <= endDate) {
        dates.push(dayFixture(date.toISOString().slice(0, 10)));
        date.setUTCDate(date.getUTCDate() + 1);
      }
      return snapshot({ days: dates });
    },
  });
  assert.equal((await getCalendar(request)).days.length, 1);
  const week = await getCalendar({ podId: POD_ID, date: '2031-01-01', view: 'week' });
  assert.equal(week.date, '2031-01-01');
  assert.deepEqual(week.days.map(({ date }) => date), [
    '2030-12-30', '2030-12-31', '2031-01-01', '2031-01-02', '2031-01-03', '2031-01-04', '2031-01-05',
  ]);
  assert.deepEqual(calls, [
    { podId: POD_ID, startDate: DATE, endDate: DATE, timezone },
    { podId: POD_ID, startDate: '2030-12-30', endDate: '2031-01-05', timezone },
  ]);
  assert.equal(week.startDate, '2030-12-30');
  assert.equal(week.endDate, '2031-01-05');
  assert.equal(week.asOf, now.toISOString());
  assert.equal(await withSnapshot(null), null);
  await assert.rejects(withSnapshot(snapshot({ settings: null })), { statusCode: 503 });
  await assert.rejects(withSnapshot(snapshot({ settings: { ...settings, timezone: 'UTC' } })), { statusCode: 503 });
});

for (const [scenario, bookings, scheduleException, cleaningWindows] of [
  ['empty schedule', [], null, []],
  ['confirmed paid booking', [reservation('confirmed')], null, []],
  ['active hold', [activeHold], null, []],
  ['elapsed hold', [elapsedHold], null, []],
  ['scheduled cleaning', [], null, [window('clean', '07:00', '08:00')]],
  ['special schedule exception', [], { is_closed: false, ...hours('08:00', '11:00') }, []],
  ['closed schedule exception', [], { is_closed: true, open_time: null, close_time: null }, []],
  ['inconsistent persisted states', [reservation('unpaid-confirmed', { payment_status: 'FAILED' }),
    reservation('paid-pending', { status: 'PENDING' })], null, []],
]) {
  test('authoritative slot parity for both configured durations with ' + scenario, async () => {
    const day = { ...dayFixture(), scheduleException, cleaningWindows };
    const raw = snapshot({ bookings, days: [day] });
    const { days: [actual] } = await withSnapshot(raw);
    for (const duration of durations) {
      const expected = await getBookingAvailability({ ...request, durationId: duration.id }, {
        now, repository: { getAvailabilitySnapshot: async () => ({ ...raw, ...day, bookings }) },
      });
      const group = actual.availableSlots.find(({ durationId }) => durationId === duration.id);
      assert.deepEqual(group.slots.map(({ startTime, endTime }) => [startTime, endTime]),
        expected.slots.map(({ startTime, endTime }) => [startTime, endTime]));
      assert.deepEqual(actual.operatingHours, expected.operatingHours);
      assert.ok(group.slots.every(({ startTime, durationId, durationMinutes }) =>
        new Date(startTime) > now && durationId === duration.id && durationMinutes === duration.duration_minutes));
      assert.equal('price' in (group.slots[0] ?? {}), false);
    }
  });
}

test('unavailable pods preserve actual operational state and agree with customer rejection', async () => {
  for (const status of ['OCCUPIED', 'MAINTENANCE']) {
    const unavailablePod = { ...pod, status };
    const raw = snapshot({ pod: unavailablePod });
    const result = await withSnapshot(raw);
    assert.equal(result.pod.status, status);
    assert.equal(result.days[0].operationallyAvailable, false);
    assert.deepEqual(result.days[0].availableSlots.map(({ slots }) => slots), [[], []]);
    assert.deepEqual(result.days[0].timetable.periods.find(period => period.kind === 'blocked'),
      { kind: 'blocked', startTime: iso('06:00'), endTime: iso('12:00') });
    assert.equal(result.days[0].scheduleException, null);
    await assert.rejects(getBookingAvailability({ ...request, durationId: durations[0].id }, {
      now, repository: { getAvailabilitySnapshot: async () => ({ ...raw, ...raw.days[0] }) },
    }), { statusCode: 409 });
  }
});

test('reservation presentation preserves lifecycle and excludes elapsed holds from blocking', async () => {
  const { days: [day] } = await withSnapshot(snapshot({ bookings: [
    activeHold, { ...activeHold, id: 'group', booking_type: 'SHARED', participantCount: 3 },
    { ...elapsedHold, id: 'elapsed' }, reservation('no-deadline', { status: 'PENDING' }),
    reservation('complete', { status: 'COMPLETED', start_time: iso('04:30'), end_time: iso('05:00') }),
    reservation('confirmed-unpaid', { payment_status: 'PENDING' }),
  ] }));
  assert.deepEqual(day.events.map(({ id, effectiveState, blocksAvailability }) => [id, effectiveState, blocksAvailability]), [
    ['hold', 'ACTIVE_HOLD', true], ['group', 'ACTIVE_HOLD', true], ['elapsed', 'ELAPSED_HOLD', false],
    ['no-deadline', 'PENDING_WITHOUT_HOLD', false], ['complete', 'COMPLETED', false],
    ['confirmed-unpaid', 'CONFIRMED', false],
  ]);
  assert.deepEqual(day.changeoverBuffers.map(({ bookingId }) => bookingId), ['hold', 'group']);
  assert.equal(day.events[1].participantCount, 3);
  assert.doesNotMatch(JSON.stringify(day.events), /private|customerEmail|accessPass/);
});

test('unions overlapping cleaning and changeover while retaining source windows and respecting close time', async () => {
  const { days: [day] } = await withSnapshot(snapshot({
    days: [{ ...dayFixture(), operatingHours: [hours('06:00', '10:00')], cleaningWindows: [
      window('outside', '05:00', '05:20'), window('clean1', '07:10', '07:45'), window('clean2', '07:20', '07:40'),
    ] }],
    bookings: [
      reservation('first', { start_time: iso('06:00'), end_time: iso('07:00') }),
      reservation('second', { start_time: iso('07:45'), end_time: iso('08:45') }),
    ],
  }));
  assert.equal(day.cleaningWindows.length, 3);
  assert.deepEqual(day.changeoverBuffers, [
    { bookingId: 'first', startTime: iso('07:00'), endTime: iso('07:15') },
    { bookingId: 'second', startTime: iso('08:45'), endTime: iso('09:00') },
  ]);
  assert.deepEqual(day.unavailableIntervals, [{ startTime: iso('06:00'), endTime: iso('09:00') }]);
  assert.deepEqual(day.availableSlots.map(({ slots }) => slots), [[], []]);
});

test('a cross-midnight session and carry-in buffer keep the customer slot boundary', async () => {
  const raw = snapshot({ asOf: iso('23:00', '2030-05-12'), bookings: [
    reservation('boundary', { start_time: iso('23:45', '2030-05-12'), end_time: iso('06:00') }),
    reservation('buffer-only', { start_time: iso('22:45', '2030-05-12'),
      end_time: iso('00:00'), eventDays: [] }),
  ] });
  const { days: [day] } = await withSnapshot(raw);
  assert.equal(day.events.length, 1);
  assert.equal(day.events[0].sessionStart, iso('23:45', '2030-05-12'));
  assert.deepEqual(day.changeoverBuffers.find(({ bookingId }) => bookingId === 'buffer-only'), {
    bookingId: 'buffer-only', startTime: iso('00:00'), endTime: iso('00:15'),
  });
  assert.equal(day.availableSlots[0].slots[0].startTime, iso('06:15'));
});

test('daily timetable unions bookable sessions and distinguishes reservations, cleaning and closed intervals', async () => {
  const { days: [day] } = await withSnapshot(snapshot({
    days: [{ ...dayFixture(), cleaningWindows: [window('clean', '09:30', '09:50'), window('overlap', '09:40', '10:00')] }],
    bookings: [
      reservation('individual', { start_time: iso('06:00'), end_time: iso('07:00') }),
      reservation('group', { booking_type: 'SHARED', start_time: iso('07:15'), end_time: iso('08:30') }),
      { ...activeHold, start_time: iso('08:45'), end_time: iso('09:15') },
      { ...elapsedHold, id: 'elapsed' },
    ],
  }));
  const { periods, ...summary } = day.timetable;
  assert.deepEqual(summary, {
    confirmedCount: 2, activeHoldCount: 1, availableMinutes: 105,
    scheduledCleaningMinutes: 30, configuredBufferMinutes: 15,
  });
  assert.deepEqual(periods.filter(period => period.kind === 'available'), [
    { kind: 'available', startTime: iso('10:00'), endTime: iso('11:45') },
  ]);
  assert.ok(periods.every((period, index) => !index || periods[index - 1].startTime <= period.startTime));
  assert.ok(['closed', 'individual', 'group', 'hold', 'cleaning', 'buffer'].every(kind => periods.some(period => period.kind === kind)));
  assert.ok(!periods.some(period => period.bookingId === 'elapsed'));
});

test('daily timetable observes revision hours, closed exceptions and historical occupancy snapshots', async () => {
  const revisedSchedule = {
    settings: { ...settings, availability_interval_minutes: 30, changeover_duration_minutes: 5 },
    durations, operatingHours: [hours('08:00', '13:00')], cleaningWindows: [],
    scheduleException: null, bookable: true,
  };
  const revisedDay = { ...dayFixture(), schedule: revisedSchedule };
  const revised = await withSnapshot(snapshot({ days: [revisedDay] }));
  assert.equal(revised.days[0].timetable.configuredBufferMinutes, 5);
  assert.deepEqual(revised.days[0].availableSlots[0].slots.slice(0, 2).map(slot => slot.startTime), [iso('08:00'), iso('08:30')]);

  const { days: [historical] } = await withSnapshot(snapshot({
    asOf: iso('06:00', '2030-05-14'),
    days: [{ ...revisedDay, schedule: { ...revisedSchedule, bookable: false,
      scheduleException: { is_closed: true, reason: 'Holiday' } } }],
    bookings: [reservation('completed', { status: 'COMPLETED', occupied_until: iso('08:25') })],
  }));
  assert.equal(historical.events[0].occupiedUntil, iso('08:25'));
  assert.equal(historical.events[0].cleaningBufferMinutes, 25);
  assert.equal(historical.timetable.availableMinutes, 0);
  assert.deepEqual(historical.timetable.periods.map(period => period.kind), ['closed', 'completed', 'buffer']);
});

test('the last supported day keeps cleaning, changeover and slots inside the local day', async () => {
  const date = '9999-12-30';
  const midnight = iso('00:00', '9999-12-31');
  const cleaning = {
    ...window('late-cleaning', '23:45', '24:00'),
    startTime: iso('23:45', date), endTime: midnight,
  };
  const getCalendar = createAdminBookingCalendarService({
    getCalendarSnapshot: async () => snapshot({
      days: [{ ...dayFixture(date), operatingHours: [hours('06:00', '24:00')], cleaningWindows: [cleaning] }],
      bookings: [reservation('late-booking', {
        start_time: iso('22:55', date), end_time: iso('23:55', date),
        availabilityDays: [date], eventDays: [date],
      })],
    }),
  });

  const { days: [day] } = await getCalendar({ podId: POD_ID, date });
  assert.equal(day.date, date);
  assert.equal(day.cleaningWindows[0].endTime, midnight);
  assert.deepEqual(day.changeoverBuffers, [{
    bookingId: 'late-booking', startTime: iso('23:55', date), endTime: midnight,
  }]);
  assert.deepEqual(day.unavailableIntervals, [{ startTime: iso('22:55', date), endTime: midnight }]);
  for (const group of day.availableSlots) {
    assert.equal(group.slots[0].startTime, iso('06:00', date));
    assert.ok(group.slots.every(({ startTime, endTime }) => startTime >= iso('06:00', date) && endTime < midnight));
  }
});

async function listen(t, app) {
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve())));
  return 'http://127.0.0.1:' + server.address().port;
}

test('pre-baseline dates succeed through the calendar API and preserve historical records without inferring rules', async t => {
  const activation = '2026-12-24T11:03:07.187846Z';
  const at = '2026-12-24T12:00:00.000000Z';
  const plan = timeline([{ ...base, activation, recorded: activation }], { at, version: '1' });
  const dates = ['2026-12-21', '2026-12-22', '2026-12-23'];
  for (const date of dates) assert.equal(plan.calendarDay(date), null);
  assert.ok(plan.calendarDay('2026-12-24'));
  const history = dates[2];
  const booking = (id, status, start, end, occupiedUntil) => reservation(id, {
    status, start_time: iso(start, history), end_time: iso(end, history), occupied_until: occupiedUntil,
    eventDays: [history], availabilityDays: [history],
  });
  const issuedEnd = iso('09:40', history);
  const bookings = [
    booking('legacy', 'COMPLETED', '06:00', '07:00'),
    booking('completed', 'COMPLETED', '08:00', '09:15', issuedEnd),
    booking('cancelled', 'CANCELLED', '08:30', '09:00', iso('09:15', history)),
  ];
  const result = snapshot({ asOf: at, days: dates.map(date => ({
    ...dayFixture(date), schedule: plan.calendarDay(date) ?? { unknown: true },
  })), bookings });
  const controller = createAdminBookingController({
    getCalendar: createAdminBookingCalendarService({ getCalendarSnapshot: async () => result }),
  });
  const app = express();
  app.use('/api/admin/bookings', createAdminBookingRouter({ requireAdminAuth: (req, _res, next) => { req.adminPermissions = fullPermissions; next(); }, controller }));
  app.use(errorMiddleware);
  const url = await listen(t, app);
  const response = await fetch(url + '/api/admin/bookings/calendar?' + new URLSearchParams({ podId: POD_ID, date: history, view: 'week' }));
  assert.equal(response.status, 200);
  const { data } = await response.json();
  for (const day of data.days) {
    assert.deepEqual(day.operatingHours, []);
    assert.deepEqual(day.availableSlots, []);
    assert.deepEqual(day.cleaningWindows, []);
    assert.deepEqual(day.unavailableIntervals, []);
    assert.equal(day.timetable.availableMinutes, null);
    assert.equal(day.timetable.scheduledCleaningMinutes, null);
    assert.equal(day.timetable.configuredBufferMinutes, null);
    assert.equal(day.timetable.periods[0].kind, 'unknown');
  }
  const day = data.days.at(-1);
  assert.equal(day.events[0].occupiedUntil, null);
  assert.equal(day.events[1].occupiedUntil, issuedEnd);
  assert.equal(day.events[2].blocksAvailability, false);
  assert.equal(day.events[2].occupiedUntil, iso('09:15', history));
  assert.deepEqual(day.changeoverBuffers, [{ bookingId: 'completed', startTime: iso('09:15', history), endTime: issuedEnd }]);
  assert.deepEqual(day.timetable.periods.map(({ kind, bookingId }) => [kind, bookingId]), [
    ['unknown', undefined], ['completed', 'legacy'], ['completed', 'completed'], ['cancelled', 'cancelled'], ['buffer', undefined],
  ]);
  assert.deepEqual(day.timetable.periods.find(period => period.kind === 'cancelled'), {
    kind: 'cancelled', bookingId: 'cancelled', startTime: iso('08:30', history), endTime: iso('09:00', history),
  });
});

test('calendar validates local dates, week limits and the following midnight before any read', async (t) => {
  const calls = [];
  const controller = createAdminBookingController({
    getCalendar: createAdminBookingCalendarService({
      async getCalendarSnapshot(range) {
        calls.push(range);
        return snapshot({ days: [] });
      },
    }),
  });
  const app = express();
  app.use('/api/admin/bookings', createAdminBookingRouter({
    requireAdminAuth: (req, _res, next) => { req.adminPermissions = fullPermissions; next(); }, controller,
  }));
  app.use(errorMiddleware);
  const base = await listen(t, app);
  const fetchCalendar = (date, view) => fetch(base + '/api/admin/bookings/calendar?' + new URLSearchParams({
    podId: POD_ID, date, ...(view ? { view } : {}),
  }));

  for (const [date, view] of [
    ['0000-12-12'], ['0001-01-01'], ['0026-12-12'], ['0099-12-31'], ['0100-01-01', 'week'],
    ['10000-01-01'], ['9999-12-31'], ['9999-12-27', 'week'],
    ['2030-2-01'], ['2030-02-30'], ['2100-02-29'], ['2030-13-01'],
  ]) {
    const response = await fetchCalendar(date, view);
    assert.equal(response.status, 400, `${date} ${view ?? 'day'}`);
    const body = await response.json();
    assert.equal(body.message, 'Validation failed');
    assert.equal(body.errors[0].field, 'date');
  }
  assert.equal(calls.length, 0);

  for (const [date, view, startDate, endDate] of [
    ['0100-01-01', 'day', '0100-01-01', '0100-01-01'],
    ['0100-01-04', 'week', '0100-01-04', '0100-01-10'],
    ['2000-02-29', 'day', '2000-02-29', '2000-02-29'],
    ['2031-01-01', 'week', '2030-12-30', '2031-01-05'],
    ['9999-12-26', 'week', '9999-12-20', '9999-12-26'],
    ['9999-12-30', 'day', '9999-12-30', '9999-12-30'],
  ]) {
    const response = await fetchCalendar(date, view);
    assert.equal(response.status, 200, `${date} ${view}`);
    const { data } = await response.json();
    assert.deepEqual([data.date, data.view, data.startDate, data.endDate], [date, view, startDate, endDate]);
    assert.deepEqual(calls.at(-1), { podId: POD_ID, startDate, endDate, timezone });
  }
});

test('calendar dispatches before booking ID validation and uses guard, query validation and no-store', async (t) => {
  const path = '/api/admin/bookings/calendar';
  const url = path + '?' + new URLSearchParams(request);
  const controller = createAdminBookingController({
    getCalendar: async (params) => params.date === DATE ? { date: params.date } : null,
    getDetails: () => assert.fail('dynamic booking ID route captured calendar'),
  });
  const createApp = (router) => {
    const app = express();
    app.use('/api/admin/bookings', router);
    app.use(errorMiddleware);
    return app;
  };
  const failClosed = await listen(t, createApp(createAdminBookingRouter({ controller })));
  const blocked = await fetch(failClosed + url);
  assert.equal(blocked.status, 503);
  assert.equal(blocked.headers.get('cache-control'), 'no-store');
  const base = await listen(t, createApp(createAdminBookingRouter({
    requireAdminAuth: (req, res, next) => req.get('x-test-calendar-admin') === 'yes' ? (req.adminPermissions = fullPermissions, next())
      : res.status(403).json({ success: false }),
    controller,
  })));
  const headers = { 'x-test-calendar-admin': 'yes' };
  assert.equal((await fetch(base + url)).status, 403);
  const valid = await fetch(base + url, { headers });
  assert.equal(valid.status, 200);
  assert.equal(valid.headers.get('cache-control'), 'no-store');
  assert.deepEqual(await valid.json(), {
    success: true, message: 'Booking calendar retrieved successfully.', data: { date: DATE },
  });
  for (const query of [
    { ...request, date: '2030-02-30' }, { ...request, view: 'month' }, { ...request, podId: 'invalid' },
    { date: DATE }, { podId: POD_ID },
  ]) {
    const invalid = await fetch(base + path + '?' + new URLSearchParams(query), { headers });
    assert.equal(invalid.status, 400);
  }
  assert.equal((await fetch(base + path + '?podId=' + POD_ID + '&date=2030-05-14', { headers })).status, 404);
  const normal = await listen(t, require('../src/app'));
  const deniedByMainApp = await fetch(normal + url, { headers });
  assert.equal(deniedByMainApp.status, 401);
  assert.equal(deniedByMainApp.headers.get('cache-control'), 'no-store');
});
