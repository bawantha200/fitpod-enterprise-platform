const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { openBookingSandbox } = require('./legacyBookingSandbox');
const bookingRepository = require('../src/modules/booking/repositories/bookingRepository');
const bookingService = require('../src/modules/booking/services/bookingService');

const TEST_NAME_PREFIX = 'fitpod_stage2_it_';
const TEST_APPLICATION_NAME = 'fitpod-stage2-booking-it';

const createRepository = (pool, customerId = null) => {
  const repository = {
    customerId,
    getCustomerProfileId: async () => repository.customerId,
    getAvailabilitySnapshot: (query) => bookingRepository.getAvailabilitySnapshot(query, pool),
    getAvailabilityData: bookingRepository.getAvailabilityData,
    createBookingHold: (payload) => bookingRepository.createBookingHold(payload, pool),
  };
  return repository;
};

const createAvailablePods = async (pool, count, pods) => {
  const marker = `${TEST_NAME_PREFIX}${randomUUID()}`;
  for (let index = 0; index < count; index += 1) {
    const name = `${marker}_${index + 1}`;
    const result = await pool.query(
      `INSERT INTO pods (name, status) VALUES ($1, 'AVAILABLE') RETURNING id, name`,
      [name]
    );
    pods.push(result.rows[0]);
  }
};

const getBookingContext = async (pool, repository) => {
  const customer = await pool.query(
    'SELECT id, user_id FROM customer_profiles WHERE user_id IS NOT NULL LIMIT 1'
  );
  assert.ok(customer.rows[0], 'The test branch needs an existing customer profile for the booking foreign key.');
  repository.customerId = customer.rows[0].id;

  const durationResult = await pool.query(
    `SELECT id, duration_minutes
       FROM booking_durations
      WHERE is_active = TRUE AND duration_minutes = 60
      ORDER BY sort_order
      LIMIT 1`
  );
  assert.ok(durationResult.rows[0], 'The test branch needs an active 60-minute duration.');

  const dateResult = await pool.query(`
    SELECT to_char((clock_timestamp() AT TIME ZONE 'Asia/Colombo')::date + 1, 'YYYY-MM-DD') AS date
  `);
  const duration = durationResult.rows[0];
  return {
    userId: customer.rows[0].user_id,
    durationId: duration.id,
    durationMinutes: Number(duration.duration_minutes),
    date: dateResult.rows[0].date,
    repository,
  };
};

const getFutureSlot = async (context, podId) => {
  const availability = await bookingService.getBookingAvailability({
    date: context.date,
    podId,
    durationId: context.durationId,
  }, { repository: context.repository });
  assert.ok(availability.slots.length > 0, 'The actual test database configuration must provide a valid future 60-minute slot.');
  return availability.slots[0];
};

const createHold = (context, podId, startTime) => bookingService.createBooking({
  userId: context.userId,
  bookingType: 'SOLO',
  startTime,
  podId,
  durationId: context.durationId,
}, { repository: context.repository });

const countTestPodData = async (pool, podIds) => {
  if (!podIds.length) return { bookings: 0, priceBreakdowns: 0 };
  const result = await pool.query(`
    SELECT
      (SELECT count(*)::int FROM bookings WHERE pod_id = ANY($1::uuid[])) AS bookings,
      (SELECT count(*)::int
         FROM booking_price_breakdowns bpb
         JOIN bookings b ON b.id = bpb.booking_id
        WHERE b.pod_id = ANY($1::uuid[])) AS price_breakdowns
  `, [podIds]);
  return result.rows[0];
};

const cleanupTestRecords = async (pool, pods) => {
  const podIds = pods.map((pod) => pod.id);
  if (!podIds.length) return { bookings: 0, priceBreakdowns: 0, pods: 0 };

  const createdBookings = await pool.query(
    'SELECT id FROM bookings WHERE pod_id = ANY($1::uuid[])',
    [podIds]
  );
  const bookingIds = createdBookings.rows.map((row) => row.id);
  let priceBreakdownsDeleted = 0;
  if (bookingIds.length) {
    const breakdowns = await pool.query(
      'DELETE FROM booking_price_breakdowns WHERE booking_id = ANY($1::uuid[])',
      [bookingIds]
    );
    priceBreakdownsDeleted = breakdowns.rowCount;
  }

  let bookingsDeleted = 0;
  if (bookingIds.length) {
    const bookings = await pool.query(
      'DELETE FROM bookings WHERE id = ANY($1::uuid[]) AND pod_id = ANY($2::uuid[])',
      [bookingIds, podIds]
    );
    bookingsDeleted = bookings.rowCount;
  }

  const podsDeleted = await pool.query(
    `DELETE FROM pods
      WHERE id = ANY($1::uuid[])
        AND name = ANY($2::text[])
        AND name LIKE $3`,
    [podIds, pods.map((pod) => pod.name), `${TEST_NAME_PREFIX}%`]
  );
  assert.equal(podsDeleted.rowCount, pods.length, 'Cleanup must delete exactly the uniquely created test pods.');

  const remaining = await countTestPodData(pool, podIds);
  assert.deepEqual(remaining, { bookings: 0, price_breakdowns: 0 });
  return {
    bookings: bookingsDeleted,
    priceBreakdowns: priceBreakdownsDeleted,
    pods: podsDeleted.rowCount,
  };
};

const withTestFixture = async (podCount, run) => {
  // This guard reads only TEST_DATABASE_URL, validates distinct endpoint/database
  // identity and branch ID, and checks the required schema before fixture writes.
  const pool = await openBookingSandbox();
  const { identity } = pool;
  const pods = [];
  try {
    await createAvailablePods(pool, podCount, pods);
    const baseline = await countTestPodData(pool, pods.map((pod) => pod.id));
    assert.deepEqual(baseline, { bookings: 0, price_breakdowns: 0 });
    const repository = createRepository(pool, null);
    const context = await getBookingContext(pool, repository);
    return await run({ pool, identity, pods, context, baseline });
  } finally {
    try {
      const cleanup = await cleanupTestRecords(pool, pods);
      console.log(JSON.stringify({
        testBranchId: identity.branch_id,
        cleanup,
        afterCleanup: await countTestPodData(pool, pods.map((pod) => pod.id)),
      }));
    } finally {
      await pool.end();
    }
  }
};

test('real PostgreSQL: simultaneous overlapping holds on one pod persist exactly one booking and breakdown', async (t) => {
  await withTestFixture(1, async ({ pool, pods, context, baseline, identity }) => {
    const slot = await getFutureSlot(context, pods[0].id);
    const results = await Promise.allSettled([
      createHold(context, pods[0].id, slot.startTime),
      createHold(context, pods[0].id, slot.startTime),
    ]);

    const successes = results.filter((result) => result.status === 'fulfilled');
    const conflicts = results.filter((result) => result.status === 'rejected');
    assert.equal(successes.length, 1, 'Exactly one simultaneous request should create a hold.');
    assert.equal(conflicts.length, 1, 'Exactly one simultaneous request should be rejected.');
    assert.equal(conflicts[0].reason.statusCode, 409);
    assert.match(conflicts[0].reason.message, /no longer available/i);

    const counts = await countTestPodData(pool, [pods[0].id]);
    const breakdowns = await pool.query(
      'SELECT count(*)::int AS count FROM booking_price_breakdowns WHERE booking_id = $1',
      [successes[0].value.booking.id]
    );
    assert.equal(counts.bookings, 1);
    assert.equal(counts.price_breakdowns, successes[0].value.pricing.segments.length);
    assert.equal(breakdowns.rows[0].count, successes[0].value.pricing.segments.length);
    t.diagnostic(JSON.stringify({
      branchId: identity.branch_id,
      persistedBeforeCleanup: counts,
      expectedBookingBreakdownCount: successes[0].value.pricing.segments.length,
      baseline,
    }));
  });
});

test('real PostgreSQL: a lock on one pod does not block a simultaneous hold on another pod', async (t) => {
  await withTestFixture(2, async ({ pool, pods, context, identity }) => {
    const [slotA, slotB] = await Promise.all([
      getFutureSlot(context, pods[0].id),
      getFutureSlot(context, pods[1].id),
    ]);

    const lockClient = await pool.connect();
    await lockClient.query('BEGIN');
    await lockClient.query('SELECT id FROM pods WHERE id = $1 FOR UPDATE', [pods[0].id]);
    let firstRequest;
    try {
      firstRequest = createHold(context, pods[0].id, slotA.startTime);
      const waitDeadline = Date.now() + 15000;
      let waiting = false;
      while (Date.now() < waitDeadline && !waiting) {
        const activity = await pool.query(`
          SELECT count(*)::int AS count
            FROM pg_stat_activity
           WHERE application_name = $1
             AND wait_event_type = 'Lock'
             AND state = 'active'
        `, [TEST_APPLICATION_NAME]);
        waiting = activity.rows[0].count > 0;
        if (!waiting) await new Promise((resolve) => setTimeout(resolve, 100));
      }
      assert.ok(waiting, 'The first request should be waiting on the explicitly held pod row lock.');

      let timeout;
      const secondResult = await Promise.race([
        createHold(context, pods[1].id, slotB.startTime),
        new Promise((_, reject) => {
          timeout = setTimeout(() => reject(new Error('Different-pod hold waited behind the first pod lock.')), 15000);
        }),
      ]).finally(() => clearTimeout(timeout));
      assert.ok(secondResult.booking.id);

      await lockClient.query('ROLLBACK');
      const firstResult = await firstRequest;
      assert.ok(firstResult.booking.id);
      const counts = await countTestPodData(pool, pods.map((pod) => pod.id));
      assert.equal(counts.bookings, 2);
      assert.equal(counts.price_breakdowns,
        firstResult.pricing.segments.length + secondResult.pricing.segments.length);
      t.diagnostic(JSON.stringify({ branchId: identity.branch_id, persistedBeforeCleanup: counts }));
    } finally {
      try { await lockClient.query('ROLLBACK'); } catch (_) { /* lock may already have been released */ }
      lockClient.release();
      if (firstRequest) await Promise.allSettled([firstRequest]);
    }
  });
});

test('real PostgreSQL: price breakdown insert failure rolls back the booking row', async (t) => {
  await withTestFixture(1, async ({ pool, pods, context, identity }) => {
    const slot = await getFutureSlot(context, pods[0].id);
    const before = await countTestPodData(pool, [pods[0].id]);
    assert.deepEqual(before, { bookings: 0, price_breakdowns: 0 });

    await assert.rejects(
      bookingRepository.createBookingHold({
        customerId: context.repository.customerId,
        podId: pods[0].id,
        bookingType: 'SOLO',
        startTime: slot.startTime,
        validateAndPrice: async () => ({
          endTime: slot.endTime,
          totalAmount: slot.price,
          durationId: context.durationId,
          durationLabel: '1 Hour',
          durationMinutes: 60,
          pricingSegments: [{
            ruleId: null,
            ruleName: 'Injected database constraint failure',
            startTime: slot.startTime,
            endTime: slot.endTime,
            durationMinutes: 60,
            pricePerHour: 'not-a-numeric-price',
            amount: slot.price,
          }],
        }),
      }, pool),
      /numeric|invalid input/i
    );

    const afterFailure = await countTestPodData(pool, [pods[0].id]);
    assert.deepEqual(afterFailure, { bookings: 0, price_breakdowns: 0 });
    t.diagnostic(JSON.stringify({ branchId: identity.branch_id, persistedAfterRollback: afterFailure }));
  });
});
