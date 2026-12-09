const { randomUUID } = require('node:crypto');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const { connectTestDatabase } = require('./testDatabaseSafety');

const schemaPattern = /^group_rounds_test_[a-f0-9]{32}$/;
const fixtureTables = ['users', 'customer_profiles', 'wallets', 'payments', 'wallet_transactions', 'pods', 'bookings',
  'booking_participants', 'booking_price_breakdowns', 'booking_passcodes'];
const groupTables = ['customer_friend_requests', 'group_booking_workflows', 'group_booking_participant_terms',
  'group_booking_eligibility_limits', 'group_booking_round_authorizations', 'group_booking_events', 'group_booking_round_two_requests'];
const fixtureAccounts = ['organizer', 'friend-one', 'friend-two'];
const disposableExecutors = new WeakSet();

const createTwoRoundSandbox = async (password, { attach = false } = {}) => {
  if (!attach && (typeof password !== 'string' || password.length < 12)) throw new Error('Use a test-only password of at least 12 characters.');
  const { pool } = await connectTestDatabase();
  let schema = `group_rounds_test_${randomUUID().replaceAll('-', '')}`;
  let ownsSchema = false;
  const db = require('../src/config/db');
  const original = { query: db.query, connect: db.connect };
  const previousJwt = process.env.JWT_SECRET;
  const executor = {
    async connect() {
      const client = await pool.connect();
      try { await client.query(`SET search_path TO ${schema}, public`); }
      catch (error) { client.release(error); throw error; }
      return client;
    },
    async query(...args) {
      const client = await executor.connect();
      try { return await client.query(...args); }
      finally { client.release(); }
    },
  };
  const close = async () => {
    disposableExecutors.delete(executor);
    db.query = original.query;
    db.connect = original.connect;
    if (previousJwt === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = previousJwt;
    try { if (ownsSchema) await pool.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`); }
    finally { await pool.end(); }
  };
  try {
    if (attach) {
      const name = typeof attach === 'string' ? attach : null;
      const { rows } = await pool.query(`SELECT nspname FROM pg_namespace
        WHERE nspname ~ '^group_rounds_test_[a-f0-9]{32}$' AND ($1::text IS NULL OR nspname = $1)`, [name]);
      if (rows.length !== 1 || !schemaPattern.test(rows[0].nspname)) throw new Error('Attach requires exactly one existing Two-Round sandbox schema.');
      schema = rows[0].nspname;
      const required = [...fixtureTables, ...groupTables, 'booking_payment_refunds'];
      const { rowCount } = await pool.query(`SELECT table_name FROM information_schema.tables
        WHERE table_schema = $1 AND table_type = 'BASE TABLE' AND table_name = ANY($2)`, [schema, required]);
      if (rowCount !== required.length) throw new Error('The existing sandbox schema is incomplete.');
      const { rows: users } = await executor.query('SELECT email FROM users ORDER BY email');
      const expected = fixtureAccounts.map((name) => `${name}@fitpod.test`).sort();
      if (users.length !== expected.length || users.some(({ email }, index) => email !== expected[index])) {
        throw new Error('The existing sandbox must contain only the synthetic fixture accounts.');
      }
      process.env.JWT_SECRET = randomUUID() + randomUUID();
      db.query = executor.query;
      db.connect = executor.connect;
      return { executor, close };
    }
    await pool.query(`CREATE SCHEMA ${schema}`);
    ownsSchema = true;
    // All writable tables reached by the sandbox routes live in this schema.
    await executor.query(fixtureTables.map((table) => `CREATE TABLE ${schema}.${table} (LIKE public.${table} INCLUDING ALL)`).join(';'));
    await executor.query(`
      CREATE TABLE ${schema}.customer_friend_requests AS
        SELECT sender_customer_id, receiver_customer_id, status, deleted_at FROM public.customer_friend_requests WITH NO DATA;
    `);
    for (const file of ['20261206_group_wallet_workflows.sql', '20261207_two_round_group_bookings.sql', '20261208_automatic_group_round_two.sql', '20261209_group_booking_shared_deadline.sql', '20261210_paid_booking_refunds.sql', '20261211_allow_wallet_refund_credits.sql']) {
      await executor.query(readFileSync(path.join(__dirname, '../migrations', file), 'utf8'));
    }
    process.env.JWT_SECRET = randomUUID() + randomUUID();
    db.query = executor.query;
    db.connect = executor.connect;
    const auth = require('../src/services/authService');
    const accounts = [];
    for (const name of fixtureAccounts) {
      const email = `${name}@fitpod.test`;
      const { user, token } = await auth.register({ name, email, password });
      const { rows } = await executor.query('SELECT id FROM customer_profiles WHERE user_id = $1', [user.id]);
      accounts.push({ userId: user.id, id: rows[0].id, email, token });
    }
    await executor.query(`
      INSERT INTO customer_friend_requests (sender_customer_id, receiver_customer_id, status)
      VALUES ($1, $2, 'ACCEPTED'), ($3, $1, 'ACCEPTED')`, accounts.map(({ userId }) => userId));
    await executor.query('UPDATE wallets SET balance = 100000');
    const { rows: [pod] } = await executor.query(
      "INSERT INTO pods (name, status, capacity) VALUES ('Two-Round Test Pod', 'AVAILABLE', $1) RETURNING id",
      [accounts.length]
    );
    disposableExecutors.add(executor);
    return { executor, close, accounts, pod, schema };
  } catch (error) { await close(); throw error; }
};

const createSandboxApp = (executor, { paidCancellationDev = false } = {}) => {
  if (paidCancellationDev && (process.env.NODE_ENV === 'production' || !disposableExecutors.has(executor))) {
    throw new Error('Paid cancellation development mode requires a disposable test sandbox.');
  }
  const express = require('express');
  const cors = require('cors');
  const app = express();
  app.locals.groupBooking = { creationEnabled: true, executor };
  if (paidCancellationDev) app.locals.paidBookingCancellation = { mode: 'ISOLATED_DEVELOPMENT', executor };
  app.use(cors({
    origin: ['http://localhost:8081', 'http://127.0.0.1:8081'],
    methods: ['GET', 'POST'],
    allowedHeaders: ['Authorization', 'Content-Type'],
  }));
  app.use(express.json());
  app.post('/api/auth/login', require('../src/controllers/authController').login);
  app.get('/api/pods', require('../src/controllers/podController').getAllPods);
  const wallet = require('../src/controllers/walletController');
  const requireAuth = require('../src/middleware/requireAuth');
  app.get('/api/wallet', requireAuth, wallet.getWallet);
  app.get('/api/wallet/transactions', requireAuth, wallet.getTransactions);
  app.use('/api/bookings', require('../src/routes/bookingRoutes'));
  app.use('/api/group-bookings', require('../src/routes/groupBookingRoutes'));
  app.use(require('../src/middleware/errorMiddleware'));
  return app;
};

module.exports = { createTwoRoundSandbox, createSandboxApp };
