const { randomUUID } = require('node:crypto');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const bcrypt = require('bcryptjs');
const { openSandbox } = require('./legacyBookingSandbox');

const schemaPattern = /^group_rounds_test_[a-f0-9]{32}$/;
const fixtureTables = ['users', 'customer_profiles', 'wallets', 'payments', 'wallet_transactions', 'pods', 'bookings',
  'booking_participants', 'booking_price_breakdowns', 'booking_passcodes'];
const groupTables = ['customer_friend_requests', 'group_booking_workflows', 'group_booking_participant_terms',
  'group_booking_eligibility_limits', 'group_booking_round_authorizations', 'group_booking_events', 'group_booking_round_two_requests'];
const fixtureAccounts = ['organizer', 'friend-one', 'friend-two'];
const disposableExecutors = new WeakSet();

async function withFixtureTransaction(pool, schema, initialize) {
  if (!schemaPattern.test(schema)) throw new Error('Invalid Two-Round sandbox schema.');
  const client = await pool.connect();
  let releaseError;
  try {
    await client.query('BEGIN');
    const fixtures = await initialize(client);
    await client.query('COMMIT');
    return fixtures;
  } catch (error) {
    try { await client.query('ROLLBACK'); }
    catch (rollbackError) { releaseError = rollbackError; }
    throw error;
  } finally {
    client.release(releaseError);
  }
}

async function insertFixtureAccount(client, schema, name, passwordHash, balance) {
  const userId = randomUUID();
  const id = randomUUID();
  const email = `${name}@fitpod.test`;
  await client.query(
    `INSERT INTO ${schema}.users (id, name, email, password_hash, user_type, account_status)
     VALUES ($1, $2, $3, $4, 'CUSTOMER', 'ACTIVE')`,
    [userId, name, email, passwordHash]
  );
  await client.query(
    `INSERT INTO ${schema}.customer_profiles (id, user_id, phone) VALUES ($1, $2, NULL)`,
    [id, userId]
  );
  await client.query(
    `INSERT INTO ${schema}.wallets (id, customer_id, balance) VALUES ($1, $2, $3)`,
    [randomUUID(), id, balance]
  );
  return { userId, id, email };
}

async function initializeSandboxFixtures(pool, schema, password) {
  if (!schemaPattern.test(schema)) throw new Error('Invalid Two-Round sandbox schema.');
  const passwordHash = await bcrypt.hash(password, 10);
  return withFixtureTransaction(pool, schema, async (client) => {
    const accounts = [];
    for (const name of fixtureAccounts) {
      accounts.push(await insertFixtureAccount(client, schema, name, passwordHash, 100000));
    }
    await client.query(
      `INSERT INTO ${schema}.customer_friend_requests (sender_customer_id, receiver_customer_id, status)
       VALUES ($1, $2, 'ACCEPTED'), ($3, $1, 'ACCEPTED')`,
      accounts.map(({ userId }) => userId)
    );
    const pod = { id: randomUUID() };
    await client.query(
      `INSERT INTO ${schema}.pods (id, name, status, capacity)
       VALUES ($1, 'Two-Round Test Pod', 'AVAILABLE', $2)`,
      [pod.id, accounts.length]
    );
    return { accounts, pod };
  });
}

const createTwoRoundSandbox = async (password, { attach = false } = {}) => {
  if (!attach && (typeof password !== 'string' || password.length < 12)) throw new Error('Use a test-only password of at least 12 characters.');
  const executor = await openSandbox('group_rounds_test_', attach);
  const { schema } = executor;
  const db = require('../src/shared/db/db');
  const original = { query: db.query, connect: db.connect };
  const previousJwt = process.env.JWT_SECRET;
  const close = async () => {
    disposableExecutors.delete(executor);
    db.query = original.query;
    db.connect = original.connect;
    if (previousJwt === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = previousJwt;
    await executor.end();
  };
  try {
    if (attach) {
      const required = [...fixtureTables, ...groupTables, 'booking_payment_refunds', 'revoked_auth_sessions'];
      const { rowCount } = await executor.query(`SELECT table_name FROM information_schema.tables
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
    // All writable tables reached by the sandbox routes live in this schema.
    await executor.query(fixtureTables.map((table) => `CREATE TABLE ${schema}.${table} (LIKE public.${table} INCLUDING ALL)`).join(';'));
    await executor.query(`
      -- Restore the empty copy to the pre-Dec-9 shape before replaying that migration.
      ALTER TABLE ${schema}.booking_participants DROP COLUMN IF EXISTS accepted_at;
      -- Both Customer authentication paths consult this ledger. Keep it across restart attachment.
      CREATE TABLE ${schema}.revoked_auth_sessions (
        token_hash text PRIMARY KEY,
        expires_at timestamptz NOT NULL
      );
      CREATE TABLE ${schema}.customer_friend_requests AS
        SELECT sender_customer_id, receiver_customer_id, status, deleted_at FROM public.customer_friend_requests WITH NO DATA;
    `);
    for (const file of ['20261206_group_wallet_workflows.sql', '20261207_two_round_group_bookings.sql', '20261208_automatic_group_round_two.sql', '20261209_group_booking_shared_deadline.sql', '20261210_paid_booking_refunds.sql', '20261211_allow_wallet_refund_credits.sql']) {
      await executor.query(readFileSync(path.join(__dirname, '../migrations', file), 'utf8'));
    }
    const { accounts, pod } = await initializeSandboxFixtures(executor, schema, password);
    process.env.JWT_SECRET = randomUUID() + randomUUID();
    db.query = executor.query;
    db.connect = executor.connect;
    const auth = require('../src/modules/customer-identity/services/authService');
    for (const account of accounts) {
      const { token } = await auth.login({ email: account.email, password });
      account.token = token;
    }
    disposableExecutors.add(executor);
    const createUnrelatedCustomer = async () => {
      if (!disposableExecutors.has(executor)) throw new Error('The owned sandbox is closed.');
      const passwordHash = await bcrypt.hash(password, 10);
      const { email } = await withFixtureTransaction(executor, schema,
        (client) => insertFixtureAccount(client, schema, 'unrelated', passwordHash, 0));
      return auth.login({ email, password });
    };
    return { executor, close, accounts, pod, schema, createUnrelatedCustomer };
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
  app.post('/api/auth/login', require('../src/modules/customer-identity/controllers/authController').login);
  app.get('/api/pods', require('../src/modules/booking/controllers/podController').getAllPods);
  const wallet = require('../src/modules/payments/controllers/walletController');
  const requireAuth = require('../src/modules/customer-identity/middleware/requireAuth');
  app.get('/api/wallet', requireAuth, wallet.getWallet);
  app.get('/api/wallet/transactions', requireAuth, wallet.getTransactions);
  app.use('/api/bookings', require('../src/modules/booking/routes/bookingRoutes'));
  app.use('/api/group-bookings', require('../src/modules/booking/routes/groupBookingRoutes'));
  app.use(require('../src/shared/http/errorMiddleware'));
  return app;
};

module.exports = { createTwoRoundSandbox, createSandboxApp, initializeSandboxFixtures };
