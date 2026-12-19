const test = require('node:test');
const assert = require('node:assert/strict');
const { validationResult } = require('express-validator');

const bookingService = require('../src/modules/booking/services/bookingService');
const { availabilityQueryValidators } = require('../src/modules/booking/validators/bookingValidators');

const POD_ID = '11111111-1111-4111-8111-111111111111';
const OTHER_POD_ID = '22222222-2222-4222-8222-222222222222';
const DURATION_IDS = [
  'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
  'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2',
  'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa3',
  'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa4',
  'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa5',
];
const DATE = '2030-05-13';
const SETTINGS = {
  timezone: 'Asia/Colombo',
  availability_interval_minutes: 15,
  changeover_duration_minutes: 15,
};
const DURATIONS = [60, 90, 120, 150, 180].map((durationMinutes, index) => ({
  id: DURATION_IDS[index],
  duration_minutes: durationMinutes,
  display_label: `${durationMinutes} minutes`,
  sort_order: index + 1,
}));
const DEFAULT_HOURS = [{ open_time: '04:00:00', close_time: '23:30:00' }];
const CLEANING_WINDOWS = [
  { start_time: '12:30:00', end_time: '13:00:00' },
  { start_time: '23:30:00', end_time: '24:00:00' },
];
const PRICING_RULES = [{
  id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
  rule_name: 'Default',
  start_time: null,
  end_time: null,
  price_per_hour: '2000.00',
  is_default: true,
  applicable_days: [0, 1, 2, 3, 4, 5, 6],
}];

const makeSnapshot = (overrides = {}) => ({
  settings: SETTINGS,
  pod: { id: POD_ID, name: 'Pod 1', status: 'AVAILABLE' },
  durations: DURATIONS,
  operatingHours: DEFAULT_HOURS,
  cleaningWindows: CLEANING_WINDOWS,
  scheduleException: null,
  pricingRules: PRICING_RULES,
  bookings: [],
  ...overrides,
});

const makeRepository = (snapshot = makeSnapshot()) => ({
  getAvailabilitySnapshot: async (query) => {
    makeRepository.lastQuery = query;
    return snapshot;
  },
});

const getAvailability = (overrides = {}, options = {}) => {
  const repository = options.repository || makeRepository(options.snapshot);
  return bookingService.getBookingAvailability({
    date: DATE,
    podId: POD_ID,
    durationId: DURATION_IDS[0],
    ...overrides,
  }, {
    repository,
    now: options.now || new Date('2030-05-12T00:00:00.000Z'),
  });
};

test('returns interval-based weekday slots and database-derived prices', async () => {
  const result = await getAvailability();

  assert.equal(result.date, DATE);
  assert.equal(result.podId, POD_ID);
  assert.equal(result.durationMinutes, 60);
  assert.equal(result.timezone, 'Asia/Colombo');
  assert.equal(result.availabilityIntervalMinutes, 15);
  assert.equal(result.changeoverDurationMinutes, 15);
  assert.equal(result.slots[0].startTime, '2030-05-12T22:30:00.000Z');
  assert.equal(result.slots[0].endTime, '2030-05-12T23:30:00.000Z');
  assert.equal(result.slots[0].price, 2000);
  assert.equal(result.slots[0].pricingSegments[0].pricePerHour, 2000);
});

test("filters today's past slots using Asia/Colombo time", async () => {
  const result = await getAvailability({}, {
    now: new Date('2030-05-12T23:30:00.000Z'), // 05:00 in Colombo
  });

  assert.ok(result.slots.every((slot) => new Date(slot.startTime) > new Date('2030-05-12T23:30:00.000Z')));
  assert.equal(result.slots[0].startTime, '2030-05-12T23:45:00.000Z');
});

test('excludes booking plus changeover intervals that overlap midday cleaning', async () => {
  const result = await getAvailability();
  const localStartMinutes = result.slots.map((slot) => {
    const date = new Date(slot.startTime);
    return (date.getUTCHours() * 60 + date.getUTCMinutes() + 330) % 1440;
  });

  assert.ok(localStartMinutes.includes(11 * 60 + 15));
  assert.ok(!localStartMinutes.includes(11 * 60 + 30));
  assert.ok(!localStartMinutes.includes(11 * 60 + 45));
});

test('excludes night cleaning overlaps and does not allow booking past midnight', async () => {
  const snapshot = makeSnapshot({
    scheduleException: {
      is_closed: false,
      open_time: '04:00:00',
      close_time: '24:00:00',
    },
  });
  const result = await getAvailability({}, { snapshot });
  const localStarts = result.slots.map((slot) => {
    const start = new Date(slot.startTime);
    return (start.getUTCHours() * 60 + start.getUTCMinutes() + 330) % 1440;
  });

  assert.ok(localStarts.includes(22 * 60 + 15));
  assert.ok(!localStarts.includes(22 * 60 + 30));
  const localDate = (value) => new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Colombo', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(new Date(value));
  assert.ok(result.slots.every((slot) => localDate(slot.endTime) === localDate(slot.startTime)));
});

test('exposes all five active configured durations and calculates each selected duration', async () => {
  for (let index = 0; index < DURATIONS.length; index += 1) {
    const result = await getAvailability({ durationId: DURATION_IDS[index] });
    assert.equal(result.durationMinutes, [60, 90, 120, 150, 180][index]);
    assert.equal(result.activeBookingDurations.length, 5);
  }
});

test('confirmed bookings block even when their hold expiry is in the past', async () => {
  const snapshot = makeSnapshot({
    bookings: [{
      start_time: '2030-05-12T22:30:00.000Z',
      end_time: '2030-05-12T23:30:00.000Z',
      hold_expires_at: '2030-05-01T00:00:00.000Z',
      status: 'CONFIRMED',
      payment_status: 'COMPLETED',
    }],
  });
  const result = await getAvailability({}, { snapshot });

  assert.ok(!result.slots.some((slot) => slot.startTime === '2030-05-12T22:30:00.000Z'));
  assert.ok(result.slots.some((slot) => slot.startTime === '2030-05-12T23:45:00.000Z'));
});

test('pending temporary holds block matching intervals until expiry', async () => {
  const snapshot = makeSnapshot({
    bookings: [{
      start_time: '2030-05-12T22:30:00.000Z',
      end_time: '2030-05-12T23:30:00.000Z',
      hold_expires_at: '2030-05-12T23:34:00.000Z',
      status: 'PENDING',
      payment_status: 'PENDING',
    }],
  });
  const result = await getAvailability({}, { snapshot });

  assert.ok(!result.slots.some((slot) => slot.startTime === '2030-05-12T22:30:00.000Z'));
});

test('expired temporary holds do not block availability', async () => {
  const snapshot = makeSnapshot({
    bookings: [{
      start_time: '2030-05-12T22:30:00.000Z',
      end_time: '2030-05-12T23:30:00.000Z',
      hold_expires_at: '2030-05-12T21:30:00.000Z',
      status: 'PENDING',
      payment_status: 'PENDING',
    }],
  });
  const result = await getAvailability({}, {
    snapshot,
    now: new Date('2030-05-12T21:45:00.000Z'), // 03:15 in Colombo; hold expired at 03:00
  });

  assert.ok(result.slots.some((slot) => slot.startTime === '2030-05-12T22:30:00.000Z'));
});

test('queries availability for the exact requested pod', async () => {
  const repository = makeRepository(makeSnapshot({ pod: { id: OTHER_POD_ID, status: 'AVAILABLE' } }));
  const result = await getAvailability({ podId: OTHER_POD_ID }, { repository });

  assert.equal(makeRepository.lastQuery.podId, OTHER_POD_ID);
  assert.equal(result.podId, OTHER_POD_ID);
});

test('closed schedule exceptions return an empty slots array', async () => {
  const snapshot = makeSnapshot({ scheduleException: { is_closed: true } });
  const result = await getAvailability({}, { snapshot });

  assert.deepEqual(result.operatingHours, []);
  assert.deepEqual(result.slots, []);
});

test('modified exception hours replace normal operating hours', async () => {
  const snapshot = makeSnapshot({
    scheduleException: {
      is_closed: false,
      open_time: '10:00:00',
      close_time: '12:00:00',
    },
  });
  const result = await getAvailability({}, { snapshot });

  assert.deepEqual(result.operatingHours, [{ openTime: '10:00:00', closeTime: '12:00:00' }]);
  assert.equal(result.slots[0].startTime, '2030-05-13T04:30:00.000Z');
  assert.ok(result.slots.every((slot) => new Date(slot.endTime) <= new Date('2030-05-13T06:30:00.000Z')));
});

test('returns no slots when no candidate fits the operating schedule', async () => {
  const snapshot = makeSnapshot({
    operatingHours: [{ open_time: '04:00:00', close_time: '05:00:00' }],
  });
  const result = await getAvailability({}, { snapshot });

  assert.deepEqual(result.slots, []);
});

test('invalid dates, pod IDs, and inactive durations are rejected', async () => {
  await assert.rejects(
    getAvailability({ date: '2030-02-30' }),
    (error) => error.statusCode === 400
  );
  await assert.rejects(
    getAvailability({ podId: 'not-a-uuid' }),
    (error) => error.statusCode === 400
  );
  await assert.rejects(
    getAvailability({ durationId: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc' }),
    (error) => error.statusCode === 400
  );
  await assert.rejects(
    getAvailability({}, { snapshot: makeSnapshot({ pod: null }) }),
    (error) => error.statusCode === 400
  );
});

test('route validators reject missing and malformed query parameters', async () => {
  const req = { query: { date: 'tomorrow', podId: POD_ID } };
  await Promise.all(availabilityQueryValidators.map((validator) => validator.run(req)));

  const errors = validationResult(req).array();
  assert.ok(errors.some((error) => error.path === 'date'));
  assert.ok(errors.some((error) => error.path === 'durationId'));
});

test('maps Asia/Colombo opening time to the correct UTC instant', async () => {
  const result = await getAvailability();
  const openingSlot = result.slots.find((slot) => slot.startTime === '2030-05-12T22:30:00.000Z');

  assert.ok(openingSlot);
  assert.equal(new Date(openingSlot.startTime).toISOString(), '2030-05-12T22:30:00.000Z');
});
