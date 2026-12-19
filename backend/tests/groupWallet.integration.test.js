const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const { connectTestDatabase } = require('./testDatabaseSafety');
const { debitGroupBookingWallets } = require('../src/modules/payments/repositories/walletRepository');
const { stageGroupWorkflow, recoverGroupDeadlines, settleGroupWorkflow } = require('../src/modules/booking/repositories/groupWalletWorkflowRepository');

test('PostgreSQL group wallet atomicity and concurrent spending', async (t) => {
  const { pool } = await connectTestDatabase();
  const schema = `group_wallet_test_${randomUUID().replaceAll('-', '')}`;
  const admin = await pool.connect();
  const customers = [randomUUID(), randomUUID()].sort();
  const createBatch = (amountCents = 6000) => ({
    bookingId: randomUUID(),
    charges: customers.map((customerId) => ({ customerId, amountCents, authorizedCents: amountCents })),
  });
  try {
    await admin.query(`CREATE SCHEMA ${schema}`);
    await admin.query(`SET search_path TO ${schema}`);
    // Isolated fixtures mirror the accounting columns and constraints used by the debit operation.
    await admin.query(`
      CREATE TABLE bookings (id uuid PRIMARY KEY, status text NOT NULL CHECK (status IN ('PENDING','CONFIRMED')));
      CREATE TABLE wallets (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), customer_id uuid NOT NULL UNIQUE,
        balance numeric(12,2) NOT NULL CHECK (balance >= 0), updated_at timestamptz);
      CREATE TABLE payments (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), booking_id uuid REFERENCES bookings(id),
        customer_id uuid NOT NULL, amount numeric(10,2) NOT NULL CHECK (amount > 0), payment_type text NOT NULL,
        payment_gateway text NOT NULL, merchant_order_id text UNIQUE, status text NOT NULL, paid_at timestamptz);
      CREATE TABLE wallet_transactions (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), wallet_id uuid REFERENCES wallets(id),
        payment_id uuid REFERENCES payments(id), amount numeric(12,2) NOT NULL CHECK (amount > 0),
        transaction_type text NOT NULL, reference_id uuid, description text);
    `);
    await admin.query('INSERT INTO wallets (customer_id, balance) VALUES ($1, 100), ($2, 100)', customers);

    const run = async (batch, options = {}) => {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        await client.query(`SET LOCAL search_path TO ${schema}`);
        const payments = await debitGroupBookingWallets(client, batch);
        await client.query('UPDATE bookings SET status = $2 WHERE id = $1', [batch.bookingId, options.invalidConfirmation ? 'INVALID' : 'CONFIRMED']);
        await client.query('COMMIT');
        return payments;
      } catch (error) {
        await client.query('ROLLBACK');
        throw error;
      } finally { client.release(); }
    };
    const fixture = async (...batches) => {
      await admin.query('TRUNCATE bookings, payments, wallet_transactions');
      await admin.query('UPDATE wallets SET balance = 100');
      for (const batch of batches) await admin.query("INSERT INTO bookings VALUES ($1, 'PENDING')", [batch.bookingId]);
    };
    const totals = async () => (await admin.query(`
      SELECT (SELECT sum(balance) FROM wallets)::text AS balance,
        (SELECT count(*) FROM payments)::int AS payments,
        (SELECT count(*) FROM wallet_transactions)::int AS ledger,
        (SELECT count(*) FROM bookings WHERE status = 'CONFIRMED')::int AS confirmed
    `)).rows[0];

    await t.test('success and identical replay record each debit exactly once', async () => {
      const batch = createBatch();
      batch.charges[0].amountCents = 6001;
      batch.charges[0].authorizedCents = 6001;
      await fixture(batch);
      const [payments, replay] = await Promise.all([run(batch), run(batch)]);
      assert.deepEqual(replay, payments);
      assert.deepEqual(await totals(), { balance: '79.99', payments: 2, ledger: 2, confirmed: 1 });
      const entries = await admin.query(`
        SELECT w.customer_id, w.balance::text, p.amount::text AS payment, wt.amount::text AS ledger
          FROM wallets w JOIN wallet_transactions wt ON wt.wallet_id = w.id
          JOIN payments p ON p.id = wt.payment_id AND p.customer_id = w.customer_id
         WHERE wt.reference_id = $1 AND wt.transaction_type = 'DEDUCTION' ORDER BY w.customer_id
      `, [batch.bookingId]);
      assert.deepEqual(entries.rows, [
        { customer_id: customers[0], balance: '39.99', payment: '60.01', ledger: '60.01' },
        { customer_id: customers[1], balance: '40.00', payment: '60.00', ledger: '60.00' },
      ]);
    });
    await t.test('authorization ceiling rejects the batch before accounting changes', async () => {
      const batch = createBatch();
      batch.charges[1].authorizedCents -= 1;
      await fixture(batch);
      await assert.rejects(run(batch), { code: 'GROUP_AUTHORIZATION' });
      assert.deepEqual(await totals(), { balance: '200.00', payments: 0, ledger: 0, confirmed: 0 });
    });
    await t.test('insufficient balance leaves both wallets untouched', async () => {
      const batch = createBatch();
      await fixture(batch);
      await admin.query('UPDATE wallets SET balance = 20 WHERE customer_id = $1', [customers[1]]);
      await assert.rejects(run(batch), { code: 'GROUP_INSUFFICIENT_FUNDS' });
      assert.deepEqual(await totals(), { balance: '120.00', payments: 0, ledger: 0, confirmed: 0 });
    });
    await t.test('a payment insertion failure after the first debit rolls back the whole batch', async () => {
      const batch = createBatch(5000);
      batch.charges[1].amountCents = 5900;
      batch.charges[1].authorizedCents = 5900;
      await fixture(batch);
      await admin.query('ALTER TABLE payments ADD CONSTRAINT fixture_payment_failure CHECK (amount <> 59)');
      try {
        await assert.rejects(run(batch), { code: '23514' });
        assert.deepEqual(await totals(), { balance: '200.00', payments: 0, ledger: 0, confirmed: 0 });
      } finally { await admin.query('ALTER TABLE payments DROP CONSTRAINT fixture_payment_failure'); }
    });
    await t.test('booking confirmation failure rolls back valid debits and ledger rows', async () => {
      const batch = createBatch();
      await fixture(batch);
      await assert.rejects(run(batch, { invalidConfirmation: true }), { code: '23514' });
      assert.deepEqual(await totals(), { balance: '200.00', payments: 0, ledger: 0, confirmed: 0 });
    });
    await t.test('concurrent batches cannot spend the same funds twice', async () => {
      const first = createBatch();
      const second = createBatch();
      await fixture(first, second);
      const results = await Promise.allSettled([run(first), run(second)]);
      assert.equal(results.filter((result) => result.status === 'fulfilled').length, 1);
      assert.equal(results.find((result) => result.status === 'rejected').reason.code, 'GROUP_INSUFFICIENT_FUNDS');
      assert.deepEqual(await totals(), { balance: '80.00', payments: 2, ledger: 2, confirmed: 1 });
    });
    await t.test('staged workflow preserves the hard reservation ceiling and settles an approved review', async () => {
      const batch = createBatch(5000);
      await fixture(batch);
      const pod = randomUUID();
      const unanswered = randomUUID();
      const userIds = [randomUUID(), randomUUID(), randomUUID()];
      await admin.query(`
        ALTER TABLE bookings DROP CONSTRAINT bookings_status_check;
        ALTER TABLE bookings ADD COLUMN customer_id uuid, ADD COLUMN pod_id uuid,
          ADD COLUMN booking_type text NOT NULL DEFAULT 'SHARED', ADD COLUMN deleted_at timestamptz,
          ADD COLUMN payment_status text NOT NULL DEFAULT 'PENDING', ADD COLUMN updated_at timestamptz,
          ADD COLUMN hold_expires_at timestamptz, ADD COLUMN total_amount numeric(10,2) DEFAULT 100,
          ADD COLUMN start_time timestamptz DEFAULT now() + interval '1 hour',
          ADD COLUMN end_time timestamptz DEFAULT now() + interval '2 hours',
          ADD COLUMN cancelled_at timestamptz, ADD COLUMN cancellation_reason text;
        CREATE TABLE pods (id uuid PRIMARY KEY);
        CREATE TABLE customer_profiles (id uuid PRIMARY KEY, user_id uuid UNIQUE NOT NULL);
        CREATE TABLE users (id uuid PRIMARY KEY, name text, user_type text, deleted_at timestamptz,
          account_status text NOT NULL DEFAULT 'ACTIVE');
        CREATE TABLE customer_friend_requests (sender_customer_id uuid, receiver_customer_id uuid, status text, deleted_at timestamptz);
        CREATE TABLE booking_participants (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), booking_id uuid NOT NULL REFERENCES bookings(id),
          customer_id uuid NOT NULL REFERENCES customer_profiles(id), status text NOT NULL, split_amount numeric(10,2) NOT NULL,
          UNIQUE (booking_id, customer_id));
        CREATE TABLE booking_price_breakdowns (booking_id uuid NOT NULL, segment_amount numeric(10,2));
        CREATE TABLE booking_passcodes (booking_id uuid PRIMARY KEY, passcode_hash text, passcode_ciphertext text, passcode_iv text,
          passcode_auth_tag text, valid_from timestamptz, valid_until timestamptz, status text);
      `);
      await admin.query(readFileSync(path.join(__dirname, '../migrations/20261206_group_wallet_workflows.sql'), 'utf8'));
      await admin.query('INSERT INTO pods VALUES ($1)', [pod]);
      await admin.query('INSERT INTO customer_profiles VALUES ($1, $2), ($3, $4), ($5, $6)', [customers[0], userIds[0], customers[1], userIds[1], unanswered, userIds[2]]);
      await admin.query("INSERT INTO users (id, name, user_type) VALUES ($1, 'Organizer', 'CUSTOMER'), ($2, 'Friend', 'CUSTOMER'), ($3, 'Unanswered', 'CUSTOMER')", userIds);
      await admin.query("INSERT INTO customer_friend_requests VALUES ($1, $2, 'ACCEPTED'), ($1, $3, 'ACCEPTED')", userIds);
      const stagedExecutor = {
        async connect() {
          const client = await pool.connect();
          try { await client.query(`SET search_path TO ${schema}`); }
          catch (error) { client.release(error); throw error; }
          return client;
        },
        async query(...args) {
          const client = await this.connect();
          try { return await client.query(...args); }
          finally { client.release(); }
        },
      };
      await admin.query('BEGIN');
      try {
        const { rows: [booking] } = await admin.query(
          "UPDATE bookings SET customer_id = $2, pod_id = $3, hold_expires_at = clock_timestamp() - interval '1 minute' WHERE id = $1 RETURNING *",
          [batch.bookingId, customers[0], pod]
        );
        await admin.query(`INSERT INTO booking_participants (booking_id, customer_id, status, split_amount)
          VALUES ($1, $2, 'ACCEPTED', 33.34), ($1, $3, 'ACCEPTED', 33.33), ($1, $4, 'PENDING', 33.33)`,
          [batch.bookingId, ...customers, unanswered]);
        await admin.query('INSERT INTO booking_price_breakdowns VALUES ($1, 100)', [batch.bookingId]);
        await stageGroupWorkflow(admin, { booking, organizerAuthorization: { version: 'fixture', maxCents: 5000 } });
        await admin.query(
          "UPDATE group_booking_participant_terms t SET authorized_at = now(), authorized_max_cents = 5000, authorization_version = 'fixture' FROM booking_participants p WHERE p.id = t.participant_id AND p.customer_id = $1",
          [customers[1]]
        );
        await admin.query('COMMIT');
      } catch (error) {
        await admin.query('ROLLBACK');
        throw error;
      }
      const before = (await admin.query('SELECT hold_expires_at FROM bookings WHERE id = $1', [batch.bookingId])).rows[0];
      await recoverGroupDeadlines(stagedExecutor);
      await recoverGroupDeadlines(stagedExecutor);
      const workflow = await admin.query('SELECT phase FROM group_booking_workflows WHERE booking_id = $1', [batch.bookingId]);
      assert.deepEqual(workflow.rows, [{ phase: 'REVIEW' }]);
      assert.deepEqual(await totals(), { balance: '200.00', payments: 0, ledger: 0, confirmed: 0 });
      const after = (await admin.query('SELECT hold_expires_at FROM bookings WHERE id = $1', [batch.bookingId])).rows[0];
      assert.equal(after.hold_expires_at.getTime(), before.hold_expires_at.getTime());
      const expired = await admin.query('SELECT status, split_amount FROM booking_participants WHERE booking_id = $1 AND customer_id = $2', [batch.bookingId, unanswered]);
      assert.deepEqual(expired.rows, [{ status: 'EXPIRED', split_amount: '0.00' }]);
      await assert.rejects(settleGroupWorkflow({ bookingId: batch.bookingId, organizerApproval: customers[1], authorizationVersion: 'fixture' }, stagedExecutor),
        { statusCode: 409 });
      await settleGroupWorkflow({ bookingId: batch.bookingId, organizerApproval: customers[0], authorizationVersion: 'fixture' }, stagedExecutor);
      assert.deepEqual(await totals(), { balance: '100.00', payments: 2, ledger: 2, confirmed: 1 });
      const pass = await admin.query('SELECT status, passcode_ciphertext IS NOT NULL AS encrypted FROM booking_passcodes WHERE booking_id = $1', [batch.bookingId]);
      assert.deepEqual(pass.rows, [{ status: 'ACTIVE', encrypted: true }]);
      assert.deepEqual(await settleGroupWorkflow({ bookingId: batch.bookingId, authorizationVersion: 'fixture' }, stagedExecutor),
        { bookingId: batch.bookingId, alreadySettled: true });
    });
  } finally {
    try { await admin.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`); }
    finally { admin.release(); await pool.end(); }
  }
});
