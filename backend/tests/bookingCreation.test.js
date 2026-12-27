const test = require('node:test');
const assert = require('node:assert/strict');
const bookingService = require('../src/modules/booking/services/bookingService');
const requireCustomerAuth = require('../src/modules/customer-identity/middleware/requireCustomerAuth');
const bookingRepository = require('../src/modules/booking/repositories/bookingRepository');
const pool = require('../src/shared/db/db');
const jwt = require('jsonwebtoken');
const bookingRoutes = require('../src/modules/booking/routes/bookingRoutes');
const { createBookingValidators } = require('../src/modules/booking/validators/bookingValidators');
const { validationResult } = require('express-validator');

const POD_ID = '11111111-1111-4111-8111-111111111111';
const OTHER_POD_ID = '22222222-2222-4222-8222-222222222222';
const DURATION_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1';
const START = '2030-05-12T22:30:00.000Z';

test('Simple LAN reports incomplete commitments safely after customer authentication and rolls back the hold', async t => {
  const express = require('express');
  const { once } = require('node:events');
  const { createCustomerApi } = require('../src/config/localCustomerApi');
  const { discoverLan, localSubnet } = require('../../scripts/lan-development.cjs');
  const adapter = process.env.FITPOD_TEST_SIMPLE_LAN === '1' ? discoverLan(process.env, true) : null;
  const host = adapter?.address || '127.0.0.1';
  const app = express();
  app.use(express.json());
  app.use('/api/bookings', bookingRoutes);
  app.use(require('../src/shared/http/errorMiddleware'));
  const server = createCustomerApi(app, {
    lan: true, simpleLan: true, simpleSubnet: adapter ? localSubnet(adapter) : ip => ip === host,
  }).listen(0, host);
  t.after(() => new Promise(resolve => server.close(resolve)));
  await once(server, 'listening');
  const logs = [];
  t.mock.method(console, 'error', (_, event) => logs.push(event));
  const statements = [];
  t.mock.method(pool, 'query', async sql => sql.includes('revoked_auth_sessions')
    ? { rowCount: 0, rows: [] } : { rowCount: 1, rows: [{ id: POD_ID }] });
  t.mock.method(pool, 'connect', async () => ({
    async query(sql) {
      statements.push(sql);
      if (sql.startsWith('SELECT u.email')) return { rows: [{ email: 'private@example.invalid' }] };
      if (sql.includes('AS restricted,')) return { rows: [{ id: 1, restricted: true, gate: true, revisions: true, evidence: 4 }] };
      if (sql.includes('AS required,')) return { rows: [{ required: true, baseline: true, retirement: true }] };
      if (sql.includes('AS commitments')) return { rows: [{ guards: true, restricted_insert: true, commitments: false }] };
      return { rowCount: 1, rows: [] };
    },
    release() {},
  }));
  const url = `http://${host}:${server.address().port}/api/bookings`;
  const options = { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ bookingType: 'SOLO', podId: POD_ID, durationId: DURATION_ID, startTime: START }) };
  assert.equal((await fetch(url, options)).status, 401);
  assert.equal(statements.length, 0);
  const previous = process.env.JWT_SECRET;
  process.env.JWT_SECRET = 'synthetic-lan-booking-test-key';
  t.after(() => {
    if (previous === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = previous;
  });
  const token = jwt.sign({ userId: POD_ID, userType: 'CUSTOMER' }, process.env.JWT_SECRET);
  options.headers.Authorization = `Bearer ${token}`;
  const response = await fetch(url, options);
  assert.equal(response.status, 503);
  const body = await response.json();
  assert.equal(body.code, 'BOOKING_NOT_READY');
  assert.match(body.message, /Keep your selection/);
  assert.deepEqual(logs, [{ status: 503, operation: 'CREATE_BOOKING_HOLD', code: 'BOOKING_NOT_READY', check: 'INCOMPLETE_COMMITMENTS' }]);
  assert.equal(statements.at(-1), 'ROLLBACK');
  assert.ok(!statements.some(sql => sql.includes('issue_booking(')));
});
const SNAPSHOT = {
  settings: { timezone: 'Asia/Colombo', availability_interval_minutes: 15, changeover_duration_minutes: 15 },
  pod: { id: POD_ID, name: 'Pod 1', status: 'AVAILABLE' },
  durations: [{ id: DURATION_ID, duration_minutes: 60, display_label: '60 minutes', sort_order: 1 }],
  operatingHours: [{ open_time: '04:00:00', close_time: '23:30:00' }],
  cleaningWindows: [
    { start_time: '12:30:00', end_time: '13:00:00' },
    { start_time: '23:30:00', end_time: '24:00:00' },
  ],
  scheduleException: null,
  pricingRules: [{ id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', rule_name: 'Default', price_per_hour: '2000.00', is_default: true, applicable_days: [0, 1, 2, 3, 4, 5, 6] }],
  bookings: [],
};

const createRepo = (snapshot = SNAPSHOT) => {
  const repository = {
    requestedPodId: null,
    getCustomerProfileId: async () => '33333333-3333-4333-8333-333333333333',
    getAvailabilityData: async () => snapshot,
    createBookingHold: async ({ podId, validateAndPrice }) => {
      repository.requestedPodId = podId;
      const values = await validateAndPrice({
        executor: {},
        pod: snapshot.pod ? { ...snapshot.pod, id: podId } : null,
        settings: snapshot.settings,
        databaseNow: new Date('2030-05-12T00:00:00.000Z'),
      });
      return {
        ...values,
        id: '44444444-4444-4444-8444-444444444444',
        total_amount: values.totalAmount,
        pricingSegments: values.pricingSegments,
      };
    },
  };
  return repository;
};

const createBooking = (repository, overrides = {}) => bookingService.createBooking({
  userId: '55555555-5555-4555-8555-555555555555',
  bookingType: 'SOLO',
  startTime: START,
  podId: POD_ID,
  durationId: DURATION_ID,
  ...overrides,
}, { repository });

test('creates the requested pod hold using the active database duration and calculated price', async () => {
  const repository = createRepo();
  const result = await createBooking(repository);

  assert.equal(repository.requestedPodId, POD_ID);
  assert.equal(result.duration.durationMinutes, 60);
  assert.equal(result.booking.endTime, '2030-05-12T23:30:00.000Z');
  assert.equal(result.pricing.totalAmount, 2000);
  assert.equal(result.pricing.segments.length, 1);
});

test('rejects malformed pod and inactive duration IDs', async () => {
  await assert.rejects(createBooking(createRepo(), { podId: 'wrong' }), (error) => error.statusCode === 400);
  await assert.rejects(createBooking(createRepo(), { durationId: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc' }), (error) => error.statusCode === 400);
});

test('generic booking creation rejects SHARED while preserving SOLO', async () => {
  let holdCreated = false;
  const repository = {
    getCustomerProfileId: async () => '33333333-3333-4333-8333-333333333333',
    createBookingHold: async () => { holdCreated = true; },
  };
  await assert.rejects(
    createBooking(repository, { bookingType: 'SHARED' }),
    (error) => error.statusCode === 400 && error.message.includes('POST /api/group-bookings')
  );
  assert.equal(holdCreated, false);

  const req = { body: { podId: POD_ID, durationId: DURATION_ID, bookingType: 'SHARED', startTime: START } };
  await Promise.all(createBookingValidators.map((validator) => validator.run(req)));
  assert.match(validationResult(req).array()[0].msg, /Use POST \/api\/group-bookings/);

  const solo = await createBooking(createRepo());
  assert.equal(solo.booking.total_amount, 2000);
});

test('rejects a selected pod that is missing or in maintenance', async () => {
  const missingPodRepo = createRepo({ ...SNAPSHOT, pod: null });
  await assert.rejects(createBooking(missingPodRepo), (error) => error.statusCode === 409);
  const maintenanceRepo = createRepo({ ...SNAPSHOT, pod: { id: POD_ID, status: 'MAINTENANCE' } });
  await assert.rejects(createBooking(maintenanceRepo), (error) => error.statusCode === 409);
  const inactiveRepo = createRepo({ ...SNAPSHOT, pod: { id: POD_ID, status: 'INACTIVE' } });
  await assert.rejects(createBooking(inactiveRepo), (error) => error.statusCode === 409);
});

test('changeover rejects candidates immediately before and after an existing booking', async () => {
  for (const existing of [
    { start_time: '2030-05-12T22:00:00.000Z', end_time: '2030-05-12T22:30:00.000Z', status: 'CONFIRMED', payment_status: 'COMPLETED' },
    { start_time: '2030-05-12T23:30:00.000Z', end_time: '2030-05-13T00:00:00.000Z', status: 'CONFIRMED', payment_status: 'COMPLETED' },
  ]) {
    const repository = createRepo({ ...SNAPSHOT, bookings: [{ ...existing, hold_expires_at: null }] });
    await assert.rejects(createBooking(repository), (error) => error.statusCode === 409);
  }
});

test('confirmed bookings block despite expired holds; pending holds block only while their hold is valid', async () => {
  for (const booking of [
    { status: 'CONFIRMED', payment_status: 'COMPLETED', hold_expires_at: '2020-01-01T00:00:00Z' },
    { status: 'CONFIRMED', payment_status: 'COMPLETED', hold_expires_at: '2020-01-01T00:00:00Z' },
    { status: 'PENDING', payment_status: 'PENDING', hold_expires_at: '2030-05-12T01:00:00Z' },
  ]) {
    const repository = createRepo({ ...SNAPSHOT, bookings: [{ ...booking, start_time: START, end_time: '2030-05-12T23:30:00Z' }] });
    await assert.rejects(createBooking(repository), (error) => error.statusCode === 409);
  }
});

test('expired, cancelled, and deleted bookings do not block', async () => {
  const bookings = [
    { status: 'PENDING', payment_status: 'PENDING', hold_expires_at: '2020-05-12T00:00:00Z' },
    { status: 'CANCELLED', hold_expires_at: null },
    { status: 'DELETED', hold_expires_at: null },
  ].map((booking) => ({ ...booking, start_time: START, end_time: '2030-05-12T23:30:00Z' }));
  const result = await createBooking(createRepo({ ...SNAPSHOT, bookings }));
  assert.equal(result.booking.id, '44444444-4444-4444-8444-444444444444');
});

test('a pending booking without a valid expiry timestamp does not block availability', async () => {
  const bookings = [{
    status: 'PENDING',
    payment_status: 'PENDING',
    hold_expires_at: null,
    start_time: START,
    end_time: '2030-05-12T23:30:00Z',
  }];
  const result = await createBooking(createRepo({ ...SNAPSHOT, bookings }));
  assert.equal(result.booking.id, '44444444-4444-4444-8444-444444444444');
});

test('schedule exceptions use the same interpretation as availability', async () => {
  const closed = createRepo({ ...SNAPSHOT, scheduleException: { is_closed: true } });
  await assert.rejects(createBooking(closed), (error) => error.statusCode === 409);
  const partial = createRepo({ ...SNAPSHOT, scheduleException: { is_closed: false, open_time: '10:00:00', close_time: null } });
  await assert.rejects(createBooking(partial), (error) => error.statusCode === 409);
});

test('rejects past starts and starts that cross local midnight', async () => {
  const pastRepo = createRepo();
  await assert.rejects(createBooking(pastRepo, { startTime: '2030-05-11T22:30:00.000Z' }), (error) => error.statusCode === 400);
  const lateSnapshot = { ...SNAPSHOT, scheduleException: { is_closed: false, open_time: '22:00:00', close_time: '24:00:00' } };
  await assert.rejects(createBooking(createRepo(lateSnapshot), { startTime: '2030-05-12T17:30:00.000Z' }), (error) => error.statusCode === 409);
});

test('customer auth rejects requests without a bearer token', () => {
  let responseCode;
  const response = { status(code) { responseCode = code; return this; }, json() { return this; } };
  requireCustomerAuth({ headers: {} }, response, () => assert.fail('unauthenticated request must not pass'));
  assert.equal(responseCode, 401);
});

const callCustomerAuth = async (authorization) => {
  let responseCode;
  let nextCalled = false;
  let requestUser;
  const req = { headers: authorization ? { authorization } : {} };
  const res = { status(code) { responseCode = code; return this; }, json() { return this; } };
  await requireCustomerAuth(req, res, (error) => {
    if (error) throw error;
    nextCalled = true;
    requestUser = req.user;
  });
  return { responseCode, nextCalled, requestUser };
};

test('customer auth rejects an invalid signature and expired token', async () => {
  const originalSecret = process.env.JWT_SECRET;
  process.env.JWT_SECRET = 'booking-review-test-secret';
  try {
    const invalid = await callCustomerAuth('Bearer not-a-valid-jwt');
    const expiredToken = jwt.sign({ userId: '55555555-5555-4555-8555-555555555555', userType: 'CUSTOMER' }, process.env.JWT_SECRET, { expiresIn: -1 });
    const expired = await callCustomerAuth(`Bearer ${expiredToken}`);
    assert.equal(invalid.responseCode, 401);
    assert.equal(expired.responseCode, 401);
  } finally {
    if (originalSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = originalSecret;
  }
});

test('customer auth accepts an active customer token and rejects revoked or non-customer tokens', async (t) => {
  const originalSecret = process.env.JWT_SECRET;
  process.env.JWT_SECRET = 'booking-review-test-secret';
  try {
    const userId = '55555555-5555-4555-8555-555555555555';
    const token = jwt.sign({ userId, email: 'customer@example.test', userType: 'CUSTOMER' }, process.env.JWT_SECRET, { expiresIn: '1h' });
    let revoked = false;
    const query = t.mock.method(pool, 'query', async (sql, params) => {
      if (sql.includes('revoked_auth_sessions')) return { rowCount: Number(revoked) };
      assert.match(sql, /JOIN customer_profiles/);
      assert.deepEqual(params, [userId]);
      return { rowCount: 1, rows: [{ id: userId }] };
    });
    const result = await callCustomerAuth(`Bearer ${token}`);
    assert.equal(result.nextCalled, true);
    assert.equal(result.requestUser.id, userId);

    revoked = true;
    assert.equal((await callCustomerAuth(`Bearer ${token}`)).responseCode, 401);

    const staffToken = jwt.sign({ userId: '66666666-6666-4666-8666-666666666666', userType: 'STAFF' }, process.env.JWT_SECRET, { expiresIn: '1h' });
    assert.equal((await callCustomerAuth(`Bearer ${staffToken}`)).responseCode, 401);
    assert.equal(query.mock.callCount(), 3);
  } finally {
    if (originalSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = originalSecret;
  }
});

test('booking lookup returns only the authenticated customer\'s booking', async () => {
  const userId = '55555555-5555-4555-8555-555555555555';
  const ownCustomerId = '33333333-3333-4333-8333-333333333333';
  const calls = [];
  const repository = {
    getCustomerProfileId: async (id) => {
      calls.push(['profile', id]);
      return id === userId ? ownCustomerId : '88888888-8888-4888-8888-888888888888';
    },
    findBookingById: async (...args) => {
      calls.push(['booking', ...args]);
      return args[1] === ownCustomerId ? { id: 'booking-1', customer_id: ownCustomerId } : null;
    },
  };

  const own = await bookingService.getBookingById('booking-1', userId, { repository });
  assert.equal(own.customer_id, ownCustomerId);
  await assert.rejects(
    bookingService.getBookingById('booking-1', '77777777-7777-4777-8777-777777777777', { repository }),
    (error) => error.statusCode === 404
  );
  assert.deepEqual(calls.slice(0, 2), [
    ['profile', userId],
    ['booking', 'booking-1', ownCustomerId],
  ]);
});

test('booking lookup route uses customer auth middleware', () => {
  const routeLayer = bookingRoutes.stack.find((layer) => layer.route?.path === '/:bookingId');
  assert.ok(routeLayer);
  assert.equal(routeLayer.route.stack[0].handle, requireCustomerAuth);
});

test('booking lookup repository applies customer ownership as a SQL predicate', async () => {
  const originalQuery = pool.query;
  let captured;
  pool.query = async (sql, params) => {
    captured = { sql: String(sql), params };
    return { rows: [] };
  };
  try {
    await bookingRepository.findBookingById('booking-1', '33333333-3333-4333-8333-333333333333');
    assert.match(captured.sql, /b\.customer_id\s*=\s*\$2/);
    assert.deepEqual(captured.params, ['booking-1', '33333333-3333-4333-8333-333333333333']);
  } finally {
    pool.query = originalQuery;
  }
});

const withMockPgClient = async (run, { podStatus = 'AVAILABLE', failOn, email = 'customer@example.invalid' } = {}) => {
  const statements = [];
  statements.queryParams = [];
  const originalConnect = pool.connect;
  pool.connect = async () => ({
    async query(sql, params) {
      const text = String(sql).replace(/\s+/g, ' ').trim();
      statements.push(text);
      statements.queryParams.push({ text, params });
      if (failOn && text.includes(failOn)) throw new Error(`mock failure at ${failOn}`);
      if (text.startsWith('SELECT u.email FROM customer_profiles')) return { rows: [{ email }] };
      if (text.startsWith('SELECT id, name, status FROM pods')) {
        return { rowCount: 1, rows: [{ id: POD_ID, name: 'Pod 1', status: podStatus }] };
      }
      if (text.includes('FROM booking_settings')) {
        return { rowCount: 1, rows: [{ id: 1, timezone: 'Asia/Colombo', availability_interval_minutes: 15, changeover_duration_minutes: 15, hold_duration_minutes: 5 }] };
      }
      if (text.includes('clock_timestamp() AS database_now')) {
        return { rowCount: 1, rows: [{ database_now: new Date('2030-05-12T00:00:00Z') }] };
      }
      if (text.includes('clock_timestamp() AS server_now')) {
        return { rowCount: 1, rows: [{ server_now: new Date('2030-05-12T00:00:01Z') }] };
      }
      if (text.includes('INSERT INTO bookings')) {
        return { rowCount: 1, rows: [{ id: '44444444-4444-4444-8444-444444444444', total_amount: '2000.00' }] };
      }
      return { rowCount: 1, rows: [] };
    },
    release() {},
  });
  try {
    return await run(statements);
  } finally {
    pool.connect = originalConnect;
  }
};

test('a pending contact email cannot authorize a booking hold', async () => {
  await withMockPgClient(async (statements) => {
    await assert.rejects(bookingRepository.createBookingHold({
      customerId: '33333333-3333-4333-8333-333333333333',
      podId: POD_ID,
      bookingType: 'SOLO',
      startTime: START,
      validateAndPrice: async () => assert.fail('pricing must not begin'),
    }), { statusCode: 403, message: /Please verify your email address/ });
    assert.equal(statements.length, 3);
    assert.equal(statements[2], 'ROLLBACK');
  }, { email: null });
});

test('hold and pricing breakdown inserts commit in the pod-locked transaction', async () => {
  await withMockPgClient(async (statements) => {
    const result = await bookingRepository.createBookingHold({
      customerId: '33333333-3333-4333-8333-333333333333',
      podId: POD_ID,
      bookingType: 'SOLO',
      startTime: START,
      validateAndPrice: async () => ({
        endTime: '2030-05-12T23:30:00.000Z',
        totalAmount: 2000,
        pricingSegments: [{ ruleId: null, ruleName: 'Default', startTime: START, endTime: '2030-05-12T23:30:00.000Z', durationMinutes: 60, pricePerHour: 2000, amount: 2000 }],
        durationId: DURATION_ID,
        durationLabel: '60 minutes',
        durationMinutes: 60,
      }),
    });
    const lockIndex = statements.findIndex((sql) => sql.includes('FOR UPDATE'));
    const bookingIndex = statements.findIndex((sql) => sql.includes('INSERT INTO bookings'));
    const breakdownIndex = statements.findIndex((sql) => sql.includes('INSERT INTO booking_price_breakdowns'));
    const commitIndex = statements.indexOf('COMMIT');
    const bookingInsert = statements.queryParams.find(({ text }) => text.includes('INSERT INTO bookings'));
    assert.ok(lockIndex >= 0 && lockIndex < bookingIndex);
    assert.ok(bookingIndex < breakdownIndex && breakdownIndex < commitIndex);
    assert.equal(bookingInsert.params[5], 5);
    assert.match(bookingInsert.text, /'PENDING', 'PENDING'/);
    assert.equal(result.durationId, DURATION_ID);
    assert.equal(result.server_now.toISOString(), '2030-05-12T00:00:01.000Z');
  });
});

test('failed in-transaction validation rolls back without inserting a hold', async () => {
  await withMockPgClient(async (statements) => {
    await assert.rejects(bookingRepository.createBookingHold({
      customerId: '33333333-3333-4333-8333-333333333333',
      podId: POD_ID,
      bookingType: 'SOLO',
      startTime: START,
      validateAndPrice: async () => { throw Object.assign(new Error('slot unavailable'), { statusCode: 409 }); },
    }), /slot unavailable/);
    assert.ok(statements.includes('ROLLBACK'));
    assert.ok(!statements.some((sql) => sql.includes('INSERT INTO bookings')));
  });
});

test('pod queries require AVAILABLE and the requested pod ID', async () => {
  const originalQuery = pool.query;
  let captured;
  pool.query = async (sql, params) => {
    const queryText = String(sql);
    if (queryText.includes('FROM booking_settings')) {
      return { rows: [{ id: 1, timezone: 'Asia/Colombo', availability_interval_minutes: 15, changeover_duration_minutes: 15 }] };
    }
    if (queryText.includes('FROM pods')) {
      captured = { sql: queryText, params };
      return { rows: [{ id: POD_ID, name: 'Pod 1', status: 'AVAILABLE' }] };
    }
    return { rows: [] };
  };
  try {
    const snapshot = await bookingRepository.getAvailabilityData({ podId: POD_ID, date: '2030-05-13', weekday: 1 });
    const pod = snapshot.pod;
    assert.equal(pod.id, POD_ID);
    assert.match(captured.sql, /status\s*=\s*'AVAILABLE'/);
    assert.deepEqual(captured.params, [POD_ID]);
  } finally {
    pool.query = originalQuery;
  }
});

test('booking hold rejects non-AVAILABLE database pod rows', async () => {
  await withMockPgClient(async (statements) => {
    await assert.rejects(bookingRepository.createBookingHold({
      customerId: '33333333-3333-4333-8333-333333333333',
      podId: POD_ID,
      bookingType: 'SOLO',
      startTime: START,
      validateAndPrice: async () => assert.fail('unavailable pod must be rejected before validation'),
    }), (error) => error.statusCode === 409);
    assert.ok(statements.some((sql) => sql.includes("status = 'AVAILABLE'") && sql.includes('FOR UPDATE')));
    assert.ok(statements.includes('ROLLBACK'));
  }, { podStatus: 'INACTIVE' });
});

test('booking hold rejects a database pod row whose ID differs from the request', async () => {
  await withMockPgClient(async (statements) => {
    await assert.rejects(bookingRepository.createBookingHold({
      customerId: '33333333-3333-4333-8333-333333333333',
      podId: OTHER_POD_ID,
      bookingType: 'SOLO',
      startTime: START,
      validateAndPrice: async () => assert.fail('mismatched pod must be rejected before validation'),
    }), (error) => error.statusCode === 409);
    assert.deepEqual(statements.queryParams.find((item) => item.text.includes('FOR UPDATE')).params, [OTHER_POD_ID]);
    assert.ok(statements.includes('ROLLBACK'));
  });
});

test('pricing breakdown insertion failure rolls back the booking insert', async () => {
  await withMockPgClient(async (statements) => {
    await assert.rejects(bookingRepository.createBookingHold({
      customerId: '33333333-3333-4333-8333-333333333333',
      podId: POD_ID,
      bookingType: 'SOLO',
      startTime: START,
      validateAndPrice: async () => ({
        endTime: '2030-05-12T23:30:00.000Z',
        totalAmount: 2000,
        pricingSegments: [{ ruleId: null, ruleName: 'Default', startTime: START, endTime: '2030-05-12T23:30:00.000Z', durationMinutes: 60, pricePerHour: 2000, amount: 2000 }],
      }),
    }), /mock failure at INSERT INTO booking_price_breakdowns/);
    assert.ok(statements.some((sql) => sql.includes('INSERT INTO bookings')));
    assert.ok(statements.some((sql) => sql.includes('INSERT INTO booking_price_breakdowns')));
    assert.ok(statements.includes('ROLLBACK'));
    assert.ok(!statements.includes('COMMIT'));
  }, { failOn: 'INSERT INTO booking_price_breakdowns' });
});

test('pricing segments round consistently and sum to the authoritative total', () => {
  const result = bookingService.calculateBookingPricing({
    startDate: new Date(START),
    durationMinutes: 2,
    timezone: 'Asia/Colombo',
    rules: [
      { id: 'default', rule_name: 'Default', is_default: true, price_per_hour: '0.30', applicable_days: [1] },
      { id: 'special', rule_name: 'Special', is_default: false, start_time: '04:01:00', end_time: '04:02:00', price_per_hour: '0.30', applicable_days: [1] },
    ],
  });
  const segmentCents = result.segments.reduce((sum, segment) => sum + Math.round(segment.amount * 100), 0);
  assert.equal(result.segments.length, 2);
  assert.equal(segmentCents, Math.round(result.totalAmount * 100));
  assert.equal(result.totalAmount, 0.02);
});

test('rounded pricing segments persist to the same total as the booking row', async () => {
  const calculated = bookingService.calculateBookingPricing({
    startDate: new Date(START),
    durationMinutes: 2,
    timezone: 'Asia/Colombo',
    rules: [
      { id: 'default', rule_name: 'Default', is_default: true, price_per_hour: '0.30', applicable_days: [1] },
      { id: 'special', rule_name: 'Special', is_default: false, start_time: '04:01:00', end_time: '04:02:00', price_per_hour: '0.30', applicable_days: [1] },
    ],
  });
  await withMockPgClient(async (statements) => {
    await bookingRepository.createBookingHold({
      customerId: '33333333-3333-4333-8333-333333333333',
      podId: POD_ID,
      bookingType: 'SOLO',
      startTime: START,
      validateAndPrice: async () => ({
        ...calculated,
        endTime: '2030-05-12T22:32:00.000Z',
        pricingSegments: calculated.segments,
      }),
    });
    const bookingInsert = statements.queryParams.find((item) => item.text.includes('INSERT INTO bookings'));
    const breakdownInserts = statements.queryParams.filter((item) => item.text.includes('INSERT INTO booking_price_breakdowns'));
    const storedSegmentCents = breakdownInserts.reduce((sum, item) => sum + Math.round(Number(item.params[7]) * 100), 0);
    assert.equal(Number(bookingInsert.params[6]), calculated.totalAmount);
    assert.equal(storedSegmentCents, Math.round(Number(bookingInsert.params[6]) * 100));
  });
});
