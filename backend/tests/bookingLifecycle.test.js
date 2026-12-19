const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const pool = require('../src/shared/db/db');
const bookingRepository = require('../src/modules/booking/repositories/bookingRepository');

const bookingId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

const withWalletClient = async (run, {
  bookingStatus = 'PENDING',
  bookingPaymentStatus = 'PENDING',
  bookingType = 'SOLO',
  balance = 5000,
  allAccepted = true,
} = {}) => {
  const originalConnect = pool.connect;
  const statements = [];
  pool.connect = async () => ({
    async query(sql) {
      const normalized = String(sql).replace(/\s+/g, ' ').trim();
      statements.push(normalized);
      if (normalized.startsWith('SELECT b.*')) {
        return { rows: [{
          id: bookingId,
          customer_id: 'customer-profile',
          status: bookingStatus,
          payment_status: bookingPaymentStatus,
          booking_type: bookingType,
          total_amount: '2500.00',
          hold_expired: false,
          start_time: new Date(Date.now() + 3600000),
          end_time: new Date(Date.now() + 7200000),
        }] };
      }
      if (normalized.startsWith('SELECT bool_and')) return { rows: [{ all_accepted: allAccepted }] };
      if (normalized.startsWith('SELECT 1 FROM payments')) return { rowCount: 0, rows: [] };
      if (normalized.startsWith('SELECT w.id')) return { rows: balance == null ? [] : [{ id: 'wallet-id', balance }] };
      if (normalized.startsWith('UPDATE wallets')) return { rows: [{ balance: balance - 2500 }] };
      if (normalized.startsWith('INSERT INTO payments')) return { rows: [{ id: 'payment-id' }] };
      return { rowCount: 1, rows: [] };
    },
    release() {},
  });
  try {
    await run(statements);
  } finally {
    pool.connect = originalConnect;
  }
};

test('wallet payment confirms a pending booking only after the full wallet transaction', async () => {
  await withWalletClient(async (statements) => {
    const payment = await bookingRepository.payBookingWithWallet({ bookingId, userId: 'customer-user' });
    assert.equal(payment.status, 'COMPLETED');
    assert.equal(payment.bookingStatus, 'CONFIRMED');
    assert.ok(statements.some((sql) => sql.startsWith('UPDATE wallets SET balance = balance -')));
    assert.ok(statements.some((sql) => sql.startsWith('INSERT INTO wallet_transactions')));
    assert.ok(statements.some((sql) => sql.includes("SET status = 'CONFIRMED', payment_status = 'COMPLETED'")));
    assert.equal(statements.at(-1), 'COMMIT');
  });
});

test('insufficient wallet balance leaves the booking pending and does not debit', async () => {
  await withWalletClient(async (statements) => {
    await assert.rejects(
      bookingRepository.payBookingWithWallet({ bookingId, userId: 'customer-user' }),
      /Insufficient wallet balance/
    );
    assert.ok(!statements.some((sql) => sql.startsWith('UPDATE wallets')));
    assert.ok(!statements.some((sql) => sql.includes("SET status = 'CONFIRMED'")));
    assert.equal(statements.at(-1), 'ROLLBACK');
  }, { balance: 1000 });
});

test('a duplicate wallet payment cannot debit an already confirmed booking', async () => {
  await withWalletClient(async (statements) => {
    await assert.rejects(
      bookingRepository.payBookingWithWallet({ bookingId, userId: 'customer-user' }),
      /Booking hold has expired or is already paid/
    );
    assert.ok(!statements.some((sql) => sql.startsWith('UPDATE wallets')));
    assert.equal(statements.at(-1), 'ROLLBACK');
  }, { bookingStatus: 'CONFIRMED', bookingPaymentStatus: 'COMPLETED' });
});

test('manual group wallet checkout rolls back before reading or updating any wallet', async () => {
  await withWalletClient(async (statements) => {
    await assert.rejects(
      bookingRepository.payBookingWithWallet({ bookingId, userId: 'customer-user' }),
      /do not support manual wallet checkout/
    );
    assert.ok(!statements.some((sql) => sql.startsWith('SELECT w.id')));
    assert.ok(!statements.some((sql) => sql.startsWith('UPDATE wallets')));
    assert.equal(statements.at(-1), 'ROLLBACK');
  }, { bookingType: 'SHARED' });
});

test('completion scheduler updates only confirmed paid bookings whose end time has passed', async () => {
  const originalQuery = pool.query;
  const statements = [];
  let updates = 1;
  pool.query = async (sql) => {
    statements.push(String(sql).replace(/\s+/g, ' ').trim());
    const rowCount = updates;
    updates = 0;
    return { rowCount, rows: rowCount ? [{ id: bookingId }] : [] };
  };
  try {
    assert.equal(await bookingRepository.completeEndedBookings(), 1);
    assert.equal(await bookingRepository.completeEndedBookings(), 0);
    assert.match(statements[0], /status = 'CONFIRMED'/);
    assert.match(statements[0], /payment_status = 'COMPLETED'/);
    assert.match(statements[0], /end_time <= clock_timestamp\(\)/);
  } finally {
    pool.query = originalQuery;
  }
});

test('booking status migration safely converts legacy ACTIVE rows and preserves payment statuses', () => {
  const migration = fs.readFileSync(path.join(__dirname, '../migrations/20261205_booking_status_lifecycle.sql'), 'utf8');
  assert.match(migration, /BEGIN;[\s\S]*LOCK TABLE bookings IN EXCLUSIVE MODE;[\s\S]*LOCK TABLE booking_participants IN EXCLUSIVE MODE;/);
  assert.match(migration, /RAISE EXCEPTION 'Booking lifecycle migration stopped: FAILED or PARTIAL payment status/);
  assert.match(migration, /RAISE EXCEPTION 'Booking lifecycle migration stopped: a paid shared booking is not fully accepted/);
  assert.match(migration, /bp\.status IS DISTINCT FROM 'ACCEPTED'/);
  assert.match(migration, /DROP CONSTRAINT IF EXISTS bookings_status_check/);
  assert.match(migration, /WHERE status = 'ACTIVE'[\s\S]*status = 'PENDING' AND payment_status = 'COMPLETED'/);
  assert.match(migration, /updated_at = CURRENT_TIMESTAMP/);
  assert.match(migration, /WHEN payment_status = 'COMPLETED' AND end_time <= CURRENT_TIMESTAMP THEN 'COMPLETED'/);
  assert.match(migration, /WHEN payment_status = 'COMPLETED' THEN 'CONFIRMED'/);
  assert.match(migration, /WHEN hold_expires_at IS NULL OR hold_expires_at <= CURRENT_TIMESTAMP THEN 'EXPIRED'/);
  assert.match(migration, /CHECK \(status IN \('PENDING', 'CONFIRMED', 'COMPLETED', 'CANCELLED', 'EXPIRED'\)\)/);
  assert.doesNotMatch(migration, /payment_status_check|ALTER COLUMN payment_status/i);
  assert.match(migration, /COMMIT;/);
});

test('booking details query returns the creation timestamp with the booking row', async () => {
  const originalQuery = pool.query;
  let capturedSql;
  pool.query = async (sql) => {
    capturedSql = String(sql);
    return { rows: [{ id: bookingId, created_at: new Date('2030-05-12T12:00:00Z') }] };
  };
  try {
    const booking = await bookingRepository.findBookingById(bookingId, 'customer-profile');
    assert.match(capturedSql, /SELECT b\.\*/);
    assert.ok(booking.created_at instanceof Date);
  } finally {
    pool.query = originalQuery;
  }
});
