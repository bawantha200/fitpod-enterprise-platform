const assert = require('node:assert/strict');
const test = require('node:test');
const pool = require('../src/shared/db/db');
const bookingRepository = require('../src/modules/booking/repositories/bookingRepository');

const bookingId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

const withCancellationFixture = async (run, overrides = {}) => {
  const originalConnect = pool.connect;
  const statements = [];
  pool.connect = async () => ({
    query: async (sql, params = []) => {
      const normalized = String(sql).replace(/\s+/g, ' ').trim();
      statements.push({ sql: normalized, params });
      if (normalized.startsWith('SELECT b.id, b.status')) {
        return { rows: [{
          id: bookingId,
          status: 'PENDING',
          payment_status: 'PENDING',
          is_expired: false,
          ...overrides.booking,
        }] };
      }
      if (normalized.startsWith('SELECT 1 FROM payments')) {
        return { rowCount: overrides.pendingPayHere ? 1 : 0, rows: overrides.pendingPayHere ? [{ '?column?': 1 }] : [] };
      }
      if (overrides.twoRounds && normalized.startsWith('SELECT to_regclass')) return { rows: [{ workflows: 'group_booking_workflows' }] };
      if (overrides.twoRounds && normalized.startsWith('SELECT g.booking_id')) return { rows: [{ booking_id: bookingId, protocol_version: 2 }] };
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

test('active unpaid booking cancellation releases the hold immediately', async () => {
  await withCancellationFixture(async (statements) => {
    const result = await bookingRepository.cancelBookingHold({ bookingId, userId: 'customer-user' });
    assert.deepEqual(result, { cancelled: true });
    assert.ok(statements.some(({ sql, params }) => sql.includes("SET status = 'CANCELLED'") && params[0] === bookingId));
    assert.ok(statements.some(({ sql }) => sql === 'COMMIT'));
  });
});

test('two-round cancellation must use the group endpoint', async () => {
  await withCancellationFixture(async (statements) => {
    await assert.rejects(bookingRepository.cancelBookingHold({ bookingId, userId: 'customer-user' }), { statusCode: 409 });
    assert.ok(statements.every(({ sql }) => !sql.startsWith('UPDATE bookings')));
  }, { booking: { booking_type: 'SHARED' }, twoRounds: true });
});

test('cancellation is refused while PayHere status is pending', async () => {
  await withCancellationFixture(async (statements) => {
    await assert.rejects(
      bookingRepository.cancelBookingHold({ bookingId, userId: 'customer-user' }),
      /PayHere payment is still being verified/
    );
    assert.ok(!statements.some(({ sql }) => sql.includes("SET status = 'CANCELLED'")));
    assert.ok(statements.some(({ sql }) => sql === 'ROLLBACK'));
  }, { pendingPayHere: true });
});

test('an expired hold transitions to EXPIRED instead of CANCELLED', async () => {
  await withCancellationFixture(async (statements) => {
    const result = await bookingRepository.cancelBookingHold({ bookingId, userId: 'customer-user' });
    assert.equal(result.statusCode, 410);
    assert.ok(statements.some(({ sql }) => sql.includes("SET status = 'EXPIRED'")));
    assert.ok(!statements.some(({ sql }) => sql.includes("SET status = 'CANCELLED'")));
  }, { booking: { is_expired: true } });
});

test('repeat cancellation is idempotent', async () => {
  await withCancellationFixture(async (statements) => {
    const result = await bookingRepository.cancelBookingHold({ bookingId, userId: 'customer-user' });
    assert.deepEqual(result, { cancelled: true, alreadyCancelled: true });
    assert.ok(!statements.some(({ sql }) => sql.includes("SET status = 'CANCELLED'")));
  }, { booking: { status: 'CANCELLED' } });
});
