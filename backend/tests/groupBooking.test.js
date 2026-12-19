const test = require('node:test');
const assert = require('node:assert/strict');
const bookingRepository = require('../src/modules/booking/repositories/bookingRepository');
const groupBookingService = require('../src/modules/booking/services/groupBookingService');
const groupBookingRoutes = require('../src/modules/booking/routes/groupBookingRoutes');
const requireCustomerAuth = require('../src/modules/customer-identity/middleware/requireCustomerAuth');
const pool = require('../src/shared/db/db');

const USER_ID = '11111111-1111-4111-8111-111111111111';
const ORGANIZER_ID = '22222222-2222-4222-8222-222222222222';
const INVITEE_A = '33333333-3333-4333-8333-333333333333';
const INVITEE_B = '44444444-4444-4444-8444-444444444444';
const POD_ID = '55555555-5555-4555-8555-555555555555';
const DURATION_ID = '66666666-6666-4666-8666-666666666666';
const BOOKING_ID = '77777777-7777-4777-8777-777777777777';
const START = '2030-05-12T22:30:00.000Z';

const createServiceRepository = (overrides = {}) => ({
  getCustomerProfileId: async () => ORGANIZER_ID,
  createGroupBooking: async ({ validateAndPrice, ...args }) => {
    const calculated = await validateAndPrice({
      executor: {},
      pod: { id: args.podId, name: 'Pod', status: 'AVAILABLE' },
      settings: { timezone: 'Asia/Colombo' },
      databaseNow: new Date('2030-05-12T00:00:00.000Z'),
    });
    return {
      booking: { id: BOOKING_ID, total_amount: calculated.totalAmount, hold_expires_at: '2030-05-12T00:10:00Z' },
      participants: [],
      ...calculated,
    };
  },
  getAvailabilityData: async ({ podId }) => ({
    settings: { timezone: 'Asia/Colombo', availability_interval_minutes: 15, changeover_duration_minutes: 15 },
    pod: { id: podId, name: 'Pod', status: 'AVAILABLE' },
    durations: [{ id: DURATION_ID, duration_minutes: 60, display_label: '60 minutes', sort_order: 1 }],
    operatingHours: [{ open_time: '00:00:00', close_time: '24:00:00' }],
    cleaningWindows: [],
    scheduleException: null,
    pricingRules: [{ id: '88888888-8888-4888-8888-888888888888', rule_name: 'Default', price_per_hour: 2000, is_default: true, applicable_days: [0, 1, 2, 3, 4, 5, 6] }],
    bookings: [],
  }),
  ...overrides,
});

test('group creation maps authenticated user to profile and reuses authoritative slot pricing', async () => {
  let captured;
  const repository = createServiceRepository({
    createGroupBooking: async (payload) => {
      captured = payload;
      const calculated = await payload.validateAndPrice({
        executor: {},
        pod: { id: POD_ID, status: 'AVAILABLE' },
        settings: { timezone: 'Asia/Colombo' },
        databaseNow: new Date('2030-05-12T00:00:00.000Z'),
      });
      return { booking: { id: BOOKING_ID, total_amount: calculated.totalAmount }, participants: [], ...calculated };
    },
  });
  const result = await groupBookingService.createGroupBooking({
    userId: USER_ID, podId: POD_ID, durationId: DURATION_ID, startTime: START,
    inviteeCustomerProfileIds: [INVITEE_A],
  }, { repository });
  assert.equal(captured.organizerId, ORGANIZER_ID);
  assert.equal(captured.startTime, START);
  assert.equal(result.groupState, 'INVITING');
  assert.equal(result.pricing.totalAmount, 2000);
  assert.equal(result.duration.durationMinutes, 60);
});

test('creation rejects malformed selections, duplicate invitees, and inviting the organizer', async () => {
  const repository = createServiceRepository();
  const create = (overrides) => groupBookingService.createGroupBooking({
    userId: USER_ID, podId: POD_ID, durationId: DURATION_ID, startTime: START,
    inviteeCustomerProfileIds: [INVITEE_A], ...overrides,
  }, { repository });
  await assert.rejects(create({ podId: 'bad' }), (error) => error.statusCode === 400);
  await assert.rejects(create({ durationId: 'bad' }), (error) => error.statusCode === 400);
  await assert.rejects(create({ inviteeCustomerProfileIds: [INVITEE_A, INVITEE_A] }), (error) => error.statusCode === 400);
  await assert.rejects(create({ inviteeCustomerProfileIds: [ORGANIZER_ID] }), (error) => error.statusCode === 400);
});

test('group booking route authenticates all endpoints and exposes required routes', () => {
  assert.equal(groupBookingRoutes.stack[0].handle, requireCustomerAuth);
  const paths = groupBookingRoutes.stack.filter((item) => item.route).map((item) => item.route.path);
  assert.deepEqual(paths, ['/', '/capabilities', '/friends', '/friends/eligibility', '/invitations', '/invitations/:invitationId', '/:bookingId/invitations/respond', '/:bookingId/invitations/:invitationId/cancel', '/:bookingId/cancel', '/:bookingId']);
});

const withMockPoolClient = async (run, { failAt, inviteeCount, capacity = 4 } = {}) => {
  const calls = [];
  const originalConnect = pool.connect;
  pool.connect = async () => ({
    async query(sql, params) {
      const text = String(sql).replace(/\s+/g, ' ').trim();
      calls.push({ text, params });
      if (failAt && text.includes(failAt)) throw new Error(`mock failure: ${failAt}`);
      if (text.startsWith('SELECT id, name, status, capacity FROM pods')) {
        return { rowCount: 1, rows: [{ id: POD_ID, name: 'Pod', status: 'AVAILABLE', capacity }] };
      }
      if (text.includes('FROM booking_settings')) {
        return { rowCount: 1, rows: [{ id: 1, timezone: 'Asia/Colombo', availability_interval_minutes: 15, hold_duration_minutes: 5, changeover_duration_minutes: 15, group_booking_expiry_minutes: 10 }] };
      }
      if (text.startsWith('WITH eligible AS')) {
        assert.equal(params[0], ORGANIZER_ID);
        assert.match(text, /FOR SHARE OF r/);
        const ids = params[1];
        const count = inviteeCount === undefined ? ids.length : inviteeCount;
        return { rowCount: count, rows: ids.slice(0, count).map((id) => ({ id })) };
      }
      if (text.includes('clock_timestamp() AS database_now')) {
        return { rowCount: 1, rows: [{ database_now: new Date(START) }] };
      }
      if (text.startsWith('INSERT INTO bookings')) {
        return { rowCount: 1, rows: [{ id: BOOKING_ID, booking_type: 'SHARED', total_amount: '100.01', status: 'PENDING', payment_status: 'PENDING', hold_expires_at: '2030-05-12T22:40:00Z' }] };
      }
      return { rowCount: 1, rows: [] };
    },
    release() {},
  });
  try { return await run(calls); } finally { pool.connect = originalConnect; }
};

test('repository creates a five-minute group hold and accepts the organizer in the same transaction', async () => {
  await withMockPoolClient(async (calls) => {
    const result = await bookingRepository.createGroupBooking({
      organizerId: ORGANIZER_ID,
      inviteeCustomerProfileIds: [INVITEE_B, INVITEE_A],
      podId: POD_ID,
      startTime: START,
      validateAndPrice: async () => ({
        endTime: '2030-05-12T23:30:00.000Z', totalAmount: 100.01,
        pricingSegments: [{ ruleName: 'Default', startTime: START, endTime: '2030-05-12T23:30:00Z', durationMinutes: 60, pricePerHour: 100.01, amount: 100.01 }],
      }),
    });
    const inserts = calls.filter((call) => call.text.includes('INSERT INTO booking_participants'));
    assert.deepEqual(result.participants.map((participant) => participant.splitAmount), [33.34, 33.34, 33.33]);
    assert.equal(result.participants.reduce((sum, participant) => sum + Math.round(participant.splitAmount * 100), 0), 10001);
    assert.equal(inserts.length, 3);
    const bookingInsert = calls.find((call) => call.text.startsWith('INSERT INTO bookings'));
    assert.match(bookingInsert.text, /clock_timestamp\(\) \+ INTERVAL '5 minutes'/);
    assert.equal(bookingInsert.params[4], 100.01);
    assert.equal(result.participants[0].status, 'ACCEPTED');
    assert.ok(result.participants.slice(1).every((participant) => participant.status === 'PENDING'));
    assert.ok(calls.findIndex((call) => call.text.includes('FOR UPDATE')) < calls.findIndex((call) => call.text.startsWith('INSERT INTO bookings')));
    assert.equal(calls.at(-1).text, 'COMMIT');
  });
});

test('group creation HTTP endpoint fails closed while wallet authorization is unavailable', async () => {
  const { createGroupBooking } = require('../src/modules/booking/controllers/groupBookingController');
  await createGroupBooking({}, {}, (error) => {
    assert.equal(error.statusCode, 503);
    assert.match(error.message, /split wallet payments/);
  });
});

test('repository rolls back the booking when participant registration fails', async () => {
  await withMockPoolClient(async (calls) => {
    await assert.rejects(bookingRepository.createGroupBooking({
      organizerId: ORGANIZER_ID, inviteeCustomerProfileIds: [INVITEE_A], podId: POD_ID, startTime: START,
      validateAndPrice: async () => ({ endTime: START, totalAmount: 12, pricingSegments: [{ ruleName: 'Default', startTime: START, endTime: START, durationMinutes: 1, pricePerHour: 12, amount: 12 }] }),
    }), /mock failure/);
    assert.ok(calls.some((call) => call.text === 'ROLLBACK'));
    assert.ok(!calls.some((call) => call.text === 'COMMIT'));
  }, { failAt: 'INSERT INTO booking_participants' });
});

test('repository rejects invitees outside accepted friendships before creating a booking', async () => {
  await withMockPoolClient(async (calls) => {
    await assert.rejects(bookingRepository.createGroupBooking({
      organizerId: ORGANIZER_ID, inviteeCustomerProfileIds: [INVITEE_A], podId: POD_ID, startTime: START,
      validateAndPrice: async () => assert.fail('invitee validation must happen first'),
    }), (error) => error.statusCode === 403);
    assert.ok(calls.some((call) => call.text.includes('JOIN users')));
    assert.ok(calls.some((call) => call.text === 'ROLLBACK'));
    assert.ok(!calls.some((call) => call.text.startsWith('INSERT INTO bookings')));
  }, { inviteeCount: 0 });
});

test('locked pod capacity includes the organizer and rejects oversized parties', async () => {
  await withMockPoolClient(async (calls) => {
    await assert.rejects(bookingRepository.createGroupBooking({
      organizerId: ORGANIZER_ID, inviteeCustomerProfileIds: [INVITEE_A, INVITEE_B], podId: POD_ID, startTime: START,
      validateAndPrice: async () => assert.fail('capacity must be validated before pricing'),
    }), (error) => error.statusCode === 400);
    assert.ok(!calls.some((call) => call.text.startsWith('INSERT INTO bookings')));
    assert.equal(calls.at(-1).text, 'ROLLBACK');
  }, { capacity: 2 });
});

test('friend lookup joins both user-ID directions and rejects nonaccepted or deleted friendships in SQL', async () => {
  const rows = [{ id: INVITEE_A, name: 'Outbound friend' }, { id: INVITEE_B, name: 'Inbound friend' }];
  const result = await bookingRepository.listAcceptedBookingFriends(ORGANIZER_ID, { async query(sql, params) {
    assert.deepEqual(params, [ORGANIZER_ID, null]);
    assert.match(sql, /r\.sender_customer_id = owner\.user_id OR r\.receiver_customer_id = owner\.user_id/);
    assert.match(sql, /THEN r\.receiver_customer_id ELSE r\.sender_customer_id END/);
    assert.match(sql, /r\.status = 'ACCEPTED' AND r\.deleted_at IS NULL/);
    assert.match(sql, /friend\.id <> owner\.id/);
    assert.match(sql, /SELECT DISTINCT id, name/);
    return { rows };
  } });
  assert.deepEqual(result, rows);
});

test('received invitation lookup checks participant ownership before opening details', async () => {
  const repository = {
    getCustomerProfileId: async () => INVITEE_A,
    findReceivedInvitationBookingId: async (id, customer) => {
      assert.equal(customer, INVITEE_A);
      return id === INVITEE_B ? BOOKING_ID : null;
    },
    getGroupBookingDetails: async (id, customer) => {
      assert.equal(id, BOOKING_ID);
      assert.equal(customer, INVITEE_A);
      return { customer_id: ORGANIZER_ID, status: 'PENDING', payment_status: 'PENDING', is_expired: false,
        participants: [{ customer_id: INVITEE_A, invitation_id: INVITEE_B, status: 'PENDING', split_amount: '100.00' }] };
    },
  };
  const details = await groupBookingService.getReceivedInvitation(INVITEE_B, USER_ID, { repository });
  assert.equal(details.viewer.invitationId, INVITEE_B);
  assert.equal(details.viewer.actionable, true);
  assert.equal(details.viewer.isOrganizer, false);
  assert.equal(details.viewer.splitAmount, '100.00');
  await assert.rejects(groupBookingService.getReceivedInvitation(ORGANIZER_ID, USER_ID, { repository }), (error) => error.statusCode === 404);
});

test('invitation response repository commits accepted/rejected state changes under booking lock', async () => {
  const originalConnect = pool.connect;
  const calls = [];
  pool.connect = async () => ({
    async query(sql) {
      const text = String(sql).replace(/\s+/g, ' ').trim();
      calls.push(text);
      if (text.startsWith('SELECT id, customer_id, status, payment_status')) return { rows: [{ id: BOOKING_ID, customer_id: ORGANIZER_ID, status: 'PENDING', payment_status: 'PENDING', hold_expires_at: '2999-01-01T00:00:00Z', is_expired: false }] };
      if (text.startsWith('SELECT id, status FROM booking_participants')) return { rows: [{ id: 'participant-id', status: 'PENDING' }] };
      return { rowCount: 1, rows: [] };
    }, release() {},
  });
  try {
    const accepted = await bookingRepository.respondToGroupInvitation({ bookingId: BOOKING_ID, customerId: INVITEE_A, response: 'ACCEPTED' });
    assert.equal(accepted.responded, true);
    assert.ok(calls[1].includes('FOR UPDATE'));
    assert.ok(calls.some((sql) => sql.startsWith("UPDATE booking_participants SET status = $2 WHERE id = $1 AND status = 'PENDING'")
      && sql.includes('b.hold_expires_at > clock_timestamp()')));
  } finally { pool.connect = originalConnect; }
});

const withInvitationClient = async (run, { bookingOverrides = {}, participantStatus = 'PENDING', expiredAtWrite = false } = {}) => {
  const originalConnect = pool.connect;
  const calls = [];
  pool.connect = async () => ({
    async query(sql) {
      const text = String(sql).replace(/\s+/g, ' ').trim();
      calls.push(text);
      if (text.startsWith('SELECT id, customer_id, status, payment_status')) {
        return { rows: [{ id: BOOKING_ID, customer_id: ORGANIZER_ID, status: 'PENDING', payment_status: 'PENDING', hold_expires_at: '2999-01-01T00:00:00Z', is_expired: false, ...bookingOverrides }] };
      }
      if (text.startsWith('SELECT id, status FROM booking_participants')) return { rows: [{ id: 'participant-id', status: participantStatus }] };
      if (expiredAtWrite && text.startsWith('UPDATE booking_participants SET status = $2')) return { rowCount: 0, rows: [] };
      return { rowCount: 1, rows: [] };
    }, release() {},
  });
  try { return await run(calls); } finally { pool.connect = originalConnect; }
};

test('declining an invitation cancels the group and expires remaining pending invitations', async () => {
  await withInvitationClient(async (calls) => {
    const result = await bookingRepository.respondToGroupInvitation({ bookingId: BOOKING_ID, customerId: INVITEE_A, response: 'DECLINED' });
    assert.equal(result.responded, true);
    assert.equal(result.groupState, 'CANCELLED');
    assert.ok(calls.some((sql) => sql.includes("UPDATE bookings SET status = 'CANCELLED'")));
    assert.ok(calls.some((sql) => sql.includes("UPDATE booking_participants SET status = 'EXPIRED'")));
    assert.equal(calls.at(-1), 'COMMIT');
  });
});

test('invitation response fails if the deadline passes before the locked write', async () => {
  await withInvitationClient(async (calls) => {
    const result = await bookingRepository.respondToGroupInvitation({ bookingId: BOOKING_ID, customerId: INVITEE_A, response: 'ACCEPTED' });
    assert.equal(result.statusCode, 410);
    assert.equal(calls.at(-1), 'ROLLBACK');
    assert.ok(!calls.some((sql) => sql.includes('bool_and')));
  }, { expiredAtWrite: true });
});

test('expired invitation responses return 410 and commit transactional expiration', async () => {
  await withInvitationClient(async (calls) => {
    const result = await bookingRepository.respondToGroupInvitation({ bookingId: BOOKING_ID, customerId: INVITEE_A, response: 'ACCEPTED' });
    assert.equal(result.statusCode, 410);
    assert.ok(calls.some((sql) => sql.includes("UPDATE booking_participants SET status = 'EXPIRED'")));
    assert.equal(calls.at(-1), 'COMMIT');
  }, { bookingOverrides: { is_expired: true } });
});

test('already answered invitations and non-invitees cannot respond twice or as organizer', async () => {
  await withInvitationClient(async (calls) => {
    const result = await bookingRepository.respondToGroupInvitation({ bookingId: BOOKING_ID, customerId: INVITEE_A, response: 'DECLINED' });
    assert.equal(result.statusCode, 409);
    assert.equal(calls.at(-1), 'ROLLBACK');
  }, { participantStatus: 'ACCEPTED' });
});

test('cancellation ownership is enforced in the locked booking query', async () => {
  const originalConnect = pool.connect;
  const calls = [];
  pool.connect = async () => ({
    async query(sql, params) {
      const text = String(sql).replace(/\s+/g, ' ').trim();
      calls.push({ text, params });
      if (text.startsWith('SELECT id, status, payment_status')) return { rows: [] };
      return { rows: [], rowCount: 0 };
    }, release() {},
  });
  try {
    const result = await bookingRepository.cancelGroupBooking({ bookingId: BOOKING_ID, organizerId: INVITEE_A });
    assert.equal(result.statusCode, 404);
    assert.match(calls[1].text, /customer_id = \$2/);
    assert.deepEqual(calls[1].params, [BOOKING_ID, INVITEE_A]);
    assert.equal(calls.at(-1).text, 'ROLLBACK');
  } finally { pool.connect = originalConnect; }
});

test('READY_FOR_PAYMENT requires a pending, unexpired booking and all accepted participants', async () => {
  const baseBooking = {
    status: 'PENDING', payment_status: 'PENDING', is_expired: false,
    participants: [{ status: 'ACCEPTED' }, { status: 'ACCEPTED' }],
  };
  const repository = (booking) => ({
    getCustomerProfileId: async () => ORGANIZER_ID,
    getGroupBookingDetails: async () => booking,
  });
  const state = async (overrides = {}) => (await groupBookingService.getGroupBookingDetails(
    BOOKING_ID, USER_ID, { repository: repository({ ...baseBooking, ...overrides }) }
  )).groupState;

  assert.equal(await state(), 'READY_FOR_PAYMENT');
  assert.equal(await state({ status: 'CANCELLED' }), 'CANCELLED');
  assert.equal(await state({ status: 'EXPIRED', is_expired: true }), 'EXPIRED');
  assert.equal(await state({ is_expired: true }), 'EXPIRED');
  assert.equal(await state({ status: 'COMPLETED' }), 'COMPLETED');
  assert.equal(await state({ payment_status: 'COMPLETED' }), 'COMPLETED');
  assert.equal(await state({ status: 'CONFIRMED' }), 'INVITING');
  assert.equal(await state({ payment_status: 'PARTIAL' }), 'INVITING');
  assert.equal(await state({ is_expired: undefined }), 'INVITING');
  assert.equal(await state({ participants: [{ status: 'ACCEPTED' }, { status: 'PENDING' }] }), 'INVITING');
});

const withCancellationClient = async (run, { status = 'PENDING', paymentStatus = 'PENDING', isExpired = false } = {}) => {
  const originalConnect = pool.connect;
  const calls = [];
  pool.connect = async () => ({
    async query(sql, params) {
      const text = String(sql).replace(/\s+/g, ' ').trim();
      calls.push({ text, params });
      if (text.startsWith('SELECT id, status, payment_status')) {
        return { rows: [{ id: BOOKING_ID, status, payment_status: paymentStatus, is_expired: isExpired }] };
      }
      return { rowCount: 1, rows: [] };
    }, release() {},
  });
  try { return await run(calls); } finally { pool.connect = originalConnect; }
};

test('organizer cancellation at/after the database deadline expires only pending participants', async () => {
  await withCancellationClient(async (calls) => {
    const result = await bookingRepository.cancelGroupBooking({ bookingId: BOOKING_ID, organizerId: ORGANIZER_ID });
    assert.equal(result.statusCode, 410);
    assert.match(calls[1].text, /hold_expires_at <= clock_timestamp\(\)/);
    assert.ok(calls.some((call) => call.text.includes("UPDATE bookings SET status = 'EXPIRED'")));
    const participantUpdate = calls.find((call) => call.text.includes("UPDATE booking_participants SET status = 'EXPIRED'"));
    assert.match(participantUpdate.text, /status = 'PENDING'/);
    assert.equal(calls.at(-1).text, 'COMMIT');
    assert.ok(!calls.some((call) => call.text.includes("status = 'ACCEPTED'")));
  }, { isExpired: true });
});

test('organizer cancellation before the deadline retains cancellation behavior', async () => {
  await withCancellationClient(async (calls) => {
    const result = await bookingRepository.cancelGroupBooking({ bookingId: BOOKING_ID, organizerId: ORGANIZER_ID });
    assert.equal(result.cancelled, true);
    assert.ok(calls.some((call) => call.text.includes("UPDATE bookings SET status = 'CANCELLED'")));
    const participantUpdate = calls.find((call) => call.text.includes("UPDATE booking_participants SET status = 'EXPIRED'"));
    assert.match(participantUpdate.text, /status = 'PENDING'/);
    assert.equal(calls.at(-1).text, 'COMMIT');
  });
});

test('invitation listing is scoped to the authenticated customer profile', async () => {
  let requestedCustomerId;
  const repository = {
    getCustomerProfileId: async (userId) => userId === USER_ID ? ORGANIZER_ID : null,
    listGroupInvitations: async (customerId) => {
      requestedCustomerId = customerId;
      return [{ booking_id: BOOKING_ID, invitation_status: 'PENDING' }];
    },
  };
  const result = await groupBookingService.listGroupInvitations(USER_ID, { repository });
  assert.equal(requestedCustomerId, ORGANIZER_ID);
  assert.equal(result[0].booking_id, BOOKING_ID);
  await assert.rejects(
    groupBookingService.listGroupInvitations('unknown-user', { repository }),
    (error) => error.statusCode === 404
  );
});

test('group details hide bookings from customers who are not organizer or participants', async () => {
  const repository = {
    getCustomerProfileId: async () => INVITEE_B,
    getGroupBookingDetails: async (_bookingId, customerId) => customerId === INVITEE_B ? null : { id: BOOKING_ID },
  };
  await assert.rejects(
    groupBookingService.getGroupBookingDetails(BOOKING_ID, USER_ID, { repository }),
    (error) => error.statusCode === 404
  );
});

test('expiration processing updates booking and pending participants transactionally', async () => {
  const originalConnect = pool.connect;
  const calls = [];
  pool.connect = async () => ({
    async query(sql) {
      const text = String(sql).replace(/\s+/g, ' ').trim();
      calls.push(text);
      if (text.startsWith('WITH expired AS')) return { rows: [{ expired_count: 2 }] };
      return { rows: [], rowCount: 0 };
    }, release() {},
  });
  try {
    assert.equal(await bookingRepository.expireBookingHolds(), 2);
    assert.match(calls[1], /UPDATE booking_participants bp/);
    assert.match(calls[1], /bp\.status = 'PENDING'/);
    assert.equal(calls.at(-1), 'COMMIT');
  } finally { pool.connect = originalConnect; }
});
