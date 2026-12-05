const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { connectTestDatabase } = require('./testDatabaseSafety');

const TEST_NAME_PREFIX = 'fitpod_group_stage1_it_';

const countBookingData = async (pool, podIds) => {
  const result = await pool.query(`
    SELECT
      (SELECT count(*)::int FROM bookings WHERE pod_id = ANY($1::uuid[])) AS bookings,
      (SELECT count(*)::int FROM booking_participants bp
         JOIN bookings b ON b.id = bp.booking_id
        WHERE b.pod_id = ANY($1::uuid[])) AS participants,
      (SELECT count(*)::int FROM booking_price_breakdowns bpb
         JOIN bookings b ON b.id = bpb.booking_id
        WHERE b.pod_id = ANY($1::uuid[])) AS price_breakdowns
  `, [podIds]);
  return result.rows[0];
};

const createRepository = (pool, bookingRepository) => ({
  getCustomerProfileId: (userId) => bookingRepository.getCustomerProfileId(userId, pool),
  getAvailabilitySnapshot: (params) => bookingRepository.getAvailabilitySnapshot(params, pool),
  getAvailabilityData: bookingRepository.getAvailabilityData,
  createGroupBooking: (params) => bookingRepository.createGroupBooking(params, pool),
  createBookingHold: (params) => bookingRepository.createBookingHold(params, pool),
  listGroupInvitations: bookingRepository.listGroupInvitations,
  getGroupBookingDetails: bookingRepository.getGroupBookingDetails,
  respondToGroupInvitation: bookingRepository.respondToGroupInvitation,
  cancelGroupBooking: bookingRepository.cancelGroupBooking,
});

const createPod = async (pool, pods, suffix = 'group') => {
  const name = `${TEST_NAME_PREFIX}${randomUUID()}_${suffix}`;
  const result = await pool.query(
    "INSERT INTO pods (name, status, capacity) VALUES ($1, 'AVAILABLE', 3) RETURNING id, name",
    [name]
  );
  pods.push(result.rows[0]);
  return result.rows[0];
};

const getContext = async (pool, bookingRepository) => {
  const customers = await pool.query(`
    WITH accepted AS (
      SELECT sender_customer_id AS owner, receiver_customer_id AS friend
        FROM customer_friend_requests WHERE status = 'ACCEPTED' AND deleted_at IS NULL
      UNION
      SELECT receiver_customer_id, sender_customer_id
        FROM customer_friend_requests WHERE status = 'ACCEPTED' AND deleted_at IS NULL
    )
    SELECT cp.id AS customer_id, cp.user_id,
           json_agg(json_build_object('customer_id', friend.id, 'user_id', friend.user_id) ORDER BY friend.id) AS invitees
      FROM accepted a
      JOIN customer_profiles cp ON cp.user_id = a.owner
      JOIN users u ON u.id = cp.user_id AND u.user_type = 'CUSTOMER' AND u.deleted_at IS NULL
      JOIN customer_profiles friend ON friend.user_id = a.friend
      JOIN users fu ON fu.id = friend.user_id AND fu.user_type = 'CUSTOMER' AND fu.deleted_at IS NULL
     GROUP BY cp.id, cp.user_id
    HAVING count(*) >= 2
     ORDER BY cp.id
     LIMIT 1
  `);
  assert.ok(customers.rows.length, 'The isolated test branch needs an organizer with two existing accepted friends.');

  const durationResult = await pool.query(`
    SELECT id, duration_minutes
      FROM booking_durations
     WHERE is_active = TRUE AND duration_minutes = 60
     ORDER BY sort_order
     LIMIT 1
  `);
  assert.ok(durationResult.rows[0], 'The isolated test branch needs an active 60-minute duration.');
  const dateResult = await pool.query(`
    SELECT to_char((clock_timestamp() AT TIME ZONE 'Asia/Colombo')::date + 1, 'YYYY-MM-DD') AS date
  `);

  const repository = createRepository(pool, bookingRepository);
  return {
    organizer: customers.rows[0],
    invitees: customers.rows[0].invitees.slice(0, 2),
    durationId: durationResult.rows[0].id,
    date: dateResult.rows[0].date,
    repository,
  };
};

const getFutureSlot = async (context, podId, bookingService) => {
  const availability = await bookingService.getBookingAvailability({
    date: context.date,
    podId,
    durationId: context.durationId,
  }, { repository: context.repository });
  assert.ok(availability.slots.length, 'The test branch must expose a valid future 60-minute slot.');
  return availability.slots[0];
};

const createGroup = async (context, pod, bookingService, groupBookingService, inviteeCount = 1) => {
  const slot = await getFutureSlot(context, pod.id, bookingService);
  const result = await groupBookingService.createGroupBooking({
    userId: context.organizer.user_id,
    podId: pod.id,
    durationId: context.durationId,
    startTime: slot.startTime,
    inviteeCustomerProfileIds: context.invitees.slice(0, inviteeCount).map((item) => item.customer_id),
  }, { repository: context.repository });
  return { result, slot };
};

const expireBookingNow = async (pool, bookingId) => {
  await pool.query(
    'UPDATE bookings SET hold_expires_at = clock_timestamp() - INTERVAL \'1 second\' WHERE id = $1',
    [bookingId]
  );
};

const readBookingAndParticipants = async (pool, bookingId) => {
  const bookingResult = await pool.query(
    'SELECT id, booking_type, status, payment_status, total_amount, hold_expires_at FROM bookings WHERE id = $1',
    [bookingId]
  );
  const participantResult = await pool.query(
    'SELECT customer_id, status, split_amount FROM booking_participants WHERE booking_id = $1 ORDER BY customer_id',
    [bookingId]
  );
  return { booking: bookingResult.rows[0], participants: participantResult.rows };
};

const withFixture = async (run) => {
  // This guard validates TEST_DATABASE_URL, its separation from DATABASE_URL,
  // the connected database identity, Neon branch ID, and required schema.
  const { pool, identity } = await connectTestDatabase();
  const pods = [];
  let db;
  let originalQuery;
  let originalConnect;
  try {
    // Import the existing implementation after the test-only DB guard. Its
    // non-injected lifecycle methods use the shared pool object; route that
    // object to the guarded test pool for the duration of this fixture.
    db = require('../src/config/db');
    originalQuery = db.query;
    originalConnect = db.connect;
    db.query = (...args) => pool.query(...args);
    db.connect = (...args) => pool.connect(...args);

    const bookingRepository = require('../src/repositories/bookingRepository');
    const bookingService = require('../src/services/bookingService');
    const groupBookingService = require('../src/services/groupBookingService');
    const context = await getContext(pool, bookingRepository);
    return await run({ pool, identity, pods, context, bookingRepository, bookingService, groupBookingService });
  } finally {
    try {
      const podIds = pods.map((pod) => pod.id);
      if (podIds.length) {
        const bookings = await pool.query('SELECT id FROM bookings WHERE pod_id = ANY($1::uuid[])', [podIds]);
        const bookingIds = bookings.rows.map((row) => row.id);
        if (bookingIds.length) {
          await pool.query('DELETE FROM booking_participants WHERE booking_id = ANY($1::uuid[])', [bookingIds]);
          await pool.query('DELETE FROM booking_price_breakdowns WHERE booking_id = ANY($1::uuid[])', [bookingIds]);
          await pool.query('DELETE FROM bookings WHERE id = ANY($1::uuid[]) AND pod_id = ANY($2::uuid[])', [bookingIds, podIds]);
        }
        const deletedPods = await pool.query(
          'DELETE FROM pods WHERE id = ANY($1::uuid[]) AND name = ANY($2::text[]) AND name LIKE $3',
          [podIds, pods.map((pod) => pod.name), `${TEST_NAME_PREFIX}%`]
        );
        assert.equal(deletedPods.rowCount, pods.length, 'Fixture cleanup must remove every created pod.');
        assert.deepEqual(await countBookingData(pool, podIds), { bookings: 0, participants: 0, price_breakdowns: 0 });
      }
    } finally {
      if (db) {
        db.query = originalQuery;
        db.connect = originalConnect;
      }
      await pool.end();
    }
  }
};

test('PostgreSQL Group Booking Stage 1 lifecycle', async (t) => {
  await t.test('creation persists organizer/invitees, exact shares, and one five-minute expiry', async () => {
    await withFixture(async ({ pool, pods, context, bookingService, groupBookingService }) => {
      const pod = await createPod(pool, pods);
      const { result } = await createGroup(context, pod, bookingService, groupBookingService, 2);
      const saved = await readBookingAndParticipants(pool, result.booking.id);

      assert.equal(saved.booking.booking_type, 'SHARED');
      assert.equal(saved.booking.status, 'PENDING');
      assert.equal(saved.booking.payment_status, 'PENDING');
      assert.equal(saved.participants.length, 3);
      assert.equal(saved.participants.find((participant) => participant.customer_id === context.organizer.customer_id).status, 'ACCEPTED');
      for (const invitee of context.invitees.slice(0, 2)) {
        assert.equal(saved.participants.find((participant) => participant.customer_id === invitee.customer_id).status, 'PENDING');
      }
      const totalCents = Math.round(Number(saved.booking.total_amount) * 100);
      const participantCents = saved.participants.reduce((sum, participant) => sum + Math.round(Number(participant.split_amount) * 100), 0);
      assert.equal(participantCents, totalCents);
      assert.equal(result.participants.reduce((sum, participant) => sum + Math.round(Number(participant.splitAmount) * 100), 0), totalCents);
      const expiry = await pool.query(`
        SELECT extract(epoch FROM (hold_expires_at - created_at)) AS expiry_seconds
          FROM bookings WHERE id = $1
      `, [result.booking.id]);
      assert.ok(Math.abs(Number(expiry.rows[0].expiry_seconds) - 300) < 2,
        'The group hold must use the shared five-minute deadline.');
    });
  });

  await t.test('invitation acceptance succeeds and duplicate response is rejected', async () => {
    await withFixture(async ({ pool, pods, context, bookingService, groupBookingService }) => {
      const pod = await createPod(pool, pods);
      const { result } = await createGroup(context, pod, bookingService, groupBookingService);
      const invitee = context.invitees[0];
      const accepted = await groupBookingService.respondToGroupInvitation(result.booking.id, invitee.user_id, 'ACCEPTED', { repository: context.repository });
      assert.equal(accepted.responded, true);
      await assert.rejects(
        groupBookingService.respondToGroupInvitation(result.booking.id, invitee.user_id, 'DECLINED', { repository: context.repository }),
        (error) => error.statusCode === 409 && /already been responded/i.test(error.message)
      );
      const saved = await readBookingAndParticipants(pool, result.booking.id);
      assert.ok(saved.participants.every((participant) => participant.status === 'ACCEPTED'));
      const details = await groupBookingService.getGroupBookingDetails(result.booking.id, context.organizer.user_id, { repository: context.repository });
      assert.equal(details.groupState, 'READY_FOR_PAYMENT');
      assert.equal(details.payment_status, 'PENDING');
    });
  });

  await t.test('decline cancels the group and expires only pending participants', async () => {
    await withFixture(async ({ pool, pods, context, bookingService, groupBookingService }) => {
      const pod = await createPod(pool, pods);
      const { result } = await createGroup(context, pod, bookingService, groupBookingService, 2);
      const invitee = context.invitees[0];
      const response = await groupBookingService.respondToGroupInvitation(result.booking.id, invitee.user_id, 'DECLINED', { repository: context.repository });
      assert.equal(response.groupState, 'CANCELLED');
      const saved = await readBookingAndParticipants(pool, result.booking.id);
      assert.equal(saved.booking.status, 'CANCELLED');
      assert.equal(saved.participants.find((participant) => participant.customer_id === context.organizer.customer_id).status, 'ACCEPTED');
      assert.equal(saved.participants.find((participant) => participant.customer_id === invitee.customer_id).status, 'DECLINED');
      assert.equal(saved.participants.find((participant) => participant.customer_id === context.invitees[1].customer_id).status, 'EXPIRED');
    });
  });

  await t.test('expired invitation response is rejected and expires pending participants', async () => {
    await withFixture(async ({ pool, pods, context, bookingService, groupBookingService }) => {
      const pod = await createPod(pool, pods);
      const { result } = await createGroup(context, pod, bookingService, groupBookingService, 2);
      await expireBookingNow(pool, result.booking.id);
      await assert.rejects(
        groupBookingService.respondToGroupInvitation(result.booking.id, context.invitees[0].user_id, 'ACCEPTED', { repository: context.repository }),
        (error) => error.statusCode === 410 && /expired/i.test(error.message)
      );
      const saved = await readBookingAndParticipants(pool, result.booking.id);
      assert.equal(saved.booking.status, 'EXPIRED');
      assert.equal(saved.participants.find((participant) => participant.customer_id === context.organizer.customer_id).status, 'ACCEPTED');
      assert.ok(saved.participants.filter((participant) => participant.customer_id !== context.organizer.customer_id)
        .every((participant) => participant.status === 'EXPIRED'));
    });
  });

  await t.test('organizer cancellation before expiry preserves accepted participants and expires pending ones', async () => {
    await withFixture(async ({ pool, pods, context, bookingService, groupBookingService }) => {
      const pod = await createPod(pool, pods);
      const { result } = await createGroup(context, pod, bookingService, groupBookingService, 2);
      await groupBookingService.respondToGroupInvitation(result.booking.id, context.invitees[0].user_id, 'ACCEPTED', { repository: context.repository });
      const cancelled = await groupBookingService.cancelGroupBooking(result.booking.id, context.organizer.user_id, { repository: context.repository });
      assert.equal(cancelled.cancelled, true);
      const saved = await readBookingAndParticipants(pool, result.booking.id);
      assert.equal(saved.booking.status, 'CANCELLED');
      assert.equal(saved.participants.find((participant) => participant.customer_id === context.organizer.customer_id).status, 'ACCEPTED');
      assert.equal(saved.participants.find((participant) => participant.customer_id === context.invitees[0].customer_id).status, 'ACCEPTED');
      assert.equal(saved.participants.find((participant) => participant.customer_id === context.invitees[1].customer_id).status, 'EXPIRED');
    });
  });

  await t.test('organizer cancellation after deadline marks booking EXPIRED, not CANCELLED', async () => {
    await withFixture(async ({ pool, pods, context, bookingService, groupBookingService }) => {
      const pod = await createPod(pool, pods);
      const { result } = await createGroup(context, pod, bookingService, groupBookingService);
      await expireBookingNow(pool, result.booking.id);
      await assert.rejects(
        groupBookingService.cancelGroupBooking(result.booking.id, context.organizer.user_id, { repository: context.repository }),
        (error) => error.statusCode === 410 && /expired/i.test(error.message)
      );
      const saved = await readBookingAndParticipants(pool, result.booking.id);
      assert.equal(saved.booking.status, 'EXPIRED');
      assert.equal(saved.participants.find((participant) => participant.customer_id === context.organizer.customer_id).status, 'ACCEPTED');
      assert.equal(saved.participants.find((participant) => participant.customer_id === context.invitees[0].customer_id).status, 'EXPIRED');
    });
  });

  await t.test('expiry scheduler expires booking and pending participants but preserves accepted participants', async () => {
    await withFixture(async ({ pool, pods, context, bookingService, groupBookingService }) => {
      const pod = await createPod(pool, pods);
      const { result } = await createGroup(context, pod, bookingService, groupBookingService, 2);
      await groupBookingService.respondToGroupInvitation(result.booking.id, context.invitees[0].user_id, 'ACCEPTED', { repository: context.repository });
      await expireBookingNow(pool, result.booking.id);
      const count = await bookingService.releaseExpiredBookingHolds();
      assert.ok(count >= 1, 'The expiry scheduler must process this expired group hold.');
      const saved = await readBookingAndParticipants(pool, result.booking.id);
      assert.equal(saved.booking.status, 'EXPIRED');
      assert.equal(saved.participants.find((participant) => participant.customer_id === context.organizer.customer_id).status, 'ACCEPTED');
      assert.equal(saved.participants.find((participant) => participant.customer_id === context.invitees[0].customer_id).status, 'ACCEPTED');
      assert.equal(saved.participants.find((participant) => participant.customer_id === context.invitees[1].customer_id).status, 'EXPIRED');
    });
  });

  await t.test('concurrent responses serialize and leave a consistent participant state', async () => {
    await withFixture(async ({ pool, pods, context, bookingService, groupBookingService }) => {
      const pod = await createPod(pool, pods);
      const { result } = await createGroup(context, pod, bookingService, groupBookingService, 2);
      const responses = await Promise.allSettled([
        groupBookingService.respondToGroupInvitation(result.booking.id, context.invitees[0].user_id, 'ACCEPTED', { repository: context.repository }),
        groupBookingService.respondToGroupInvitation(result.booking.id, context.invitees[0].user_id, 'ACCEPTED', { repository: context.repository }),
      ]);
      assert.equal(responses.filter((item) => item.status === 'fulfilled').length, 1);
      const rejected = responses.find((item) => item.status === 'rejected');
      assert.equal(rejected.reason.statusCode, 409);
      await groupBookingService.respondToGroupInvitation(result.booking.id, context.invitees[1].user_id, 'ACCEPTED', { repository: context.repository });
      const saved = await readBookingAndParticipants(pool, result.booking.id);
      assert.ok(saved.participants.every((participant) => participant.status === 'ACCEPTED'));
      const details = await groupBookingService.getGroupBookingDetails(result.booking.id, context.organizer.user_id, { repository: context.repository });
      assert.equal(details.groupState, 'READY_FOR_PAYMENT');
      assert.equal(details.payment_status, 'PENDING');
    });
  });

  await t.test('failed price-breakdown insert rolls back booking, participant, and breakdown rows', async () => {
    await withFixture(async ({ pool, pods, context, bookingService, bookingRepository }) => {
      const pod = await createPod(pool, pods);
      const slot = await getFutureSlot(context, pod.id, bookingService);
      const before = await countBookingData(pool, [pod.id]);
      assert.deepEqual(before, { bookings: 0, participants: 0, price_breakdowns: 0 });
      await assert.rejects(bookingRepository.createGroupBooking({
        organizerId: context.organizer.customer_id,
        inviteeCustomerProfileIds: [context.invitees[0].customer_id],
        podId: pod.id,
        startTime: slot.startTime,
        validateAndPrice: async () => ({
          endTime: slot.endTime,
          totalAmount: slot.price,
          durationId: context.durationId,
          durationLabel: 'Database rollback integration fixture',
          durationMinutes: 60,
          pricingSegments: [{
            ruleId: null,
            ruleName: 'Injected numeric constraint failure',
            startTime: slot.startTime,
            endTime: slot.endTime,
            durationMinutes: 60,
            pricePerHour: 'not-a-numeric-price',
            amount: slot.price,
          }],
        }),
      }, pool), /numeric|invalid input/i);
      assert.deepEqual(await countBookingData(pool, [pod.id]), { bookings: 0, participants: 0, price_breakdowns: 0 });
    });
  });

  await t.test('SOLO booking begins pending and booking details include created_at', async () => {
    await withFixture(async ({ pool, pods, context, bookingService, bookingRepository }) => {
      const pod = await createPod(pool, pods, 'solo-regression');
      const slot = await getFutureSlot(context, pod.id, bookingService);
      const result = await bookingService.createBooking({
        userId: context.organizer.user_id,
        bookingType: 'SOLO',
        startTime: slot.startTime,
        podId: pod.id,
        durationId: context.durationId,
      }, { repository: context.repository });
      const saved = await readBookingAndParticipants(pool, result.booking.id);
      const settings = await pool.query('SELECT hold_duration_minutes FROM booking_settings WHERE id = 1');
      const hold = await pool.query(`
        SELECT extract(epoch FROM (hold_expires_at - created_at)) AS expiry_seconds
          FROM bookings WHERE id = $1
      `, [result.booking.id]);
      assert.equal(saved.booking.booking_type, 'SOLO');
      assert.equal(saved.booking.status, 'PENDING');
      assert.equal(saved.booking.payment_status, 'PENDING');
      assert.equal(saved.participants.length, 0);
      assert.ok(Math.abs(Number(hold.rows[0].expiry_seconds) - Number(settings.rows[0].hold_duration_minutes) * 60) < 2);
      const details = await bookingRepository.findBookingById(result.booking.id, context.organizer.customer_id);
      assert.ok(details.created_at, 'Booking details must return the record creation timestamp.');
    });
  });
});
