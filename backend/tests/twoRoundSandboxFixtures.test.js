const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const test = require('node:test');
const jwt = require('jsonwebtoken');
const { pgBin, startFixtureDatabase } = require('./fixtures/staffSessionPostgres');
const { initializeSandboxFixtures } = require('./twoRoundSandbox');

const tables = ['users', 'customer_profiles', 'wallets', 'customer_friend_requests', 'pods'];

async function initializePublicTables(pool) {
  await pool.query(`
    CREATE TABLE public.users (
      id uuid PRIMARY KEY, name text NOT NULL, email text NOT NULL UNIQUE,
      password_hash text NOT NULL, user_type text NOT NULL, account_status text NOT NULL, deleted_at timestamptz
    );
    CREATE TABLE public.customer_profiles (
      id uuid PRIMARY KEY, user_id uuid NOT NULL UNIQUE, phone text, height numeric, weight numeric
    );
    CREATE TABLE public.wallets (id uuid PRIMARY KEY, customer_id uuid NOT NULL UNIQUE, balance numeric NOT NULL);
    CREATE TABLE public.customer_friend_requests (
      sender_customer_id uuid NOT NULL, receiver_customer_id uuid NOT NULL, status text NOT NULL
    );
    CREATE TABLE public.pods (id uuid PRIMARY KEY, name text NOT NULL, status text NOT NULL, capacity integer NOT NULL);
  `);
}

async function createTestSchema(pool) {
  const schema = `group_rounds_test_${randomUUID().replaceAll('-', '')}`;
  await pool.query(`CREATE SCHEMA ${schema}`);
  for (const table of tables) {
    await pool.query(`CREATE TABLE ${schema}.${table} (LIKE public.${table} INCLUDING ALL)`);
  }
  return schema;
}

async function fixtureCounts(pool, schema) {
  const { rows: [counts] } = await pool.query(`SELECT ${tables.map(
    (table) => `(SELECT count(*)::int FROM ${schema}.${table}) AS ${table}`
  ).join(', ')}`);
  return counts;
}

test('fixture initialization rejects public and malformed schema names before connecting', async () => {
  const pool = { connect: () => assert.fail('Invalid fixture schemas must never open a connection.') };
  for (const schema of ['public', 'group_rounds_test_not_a_uuid']) {
    await assert.rejects(initializeSandboxFixtures(pool, schema, randomUUID()), /Invalid Two-Round sandbox schema/);
  }
});

test('local PostgreSQL sandbox fixtures stay private, support real login, and roll back together', { skip: !pgBin }, async (t) => {
  const pool = await startFixtureDatabase(t, { initialize: initializePublicTables });
  const publicBefore = await fixtureCounts(pool, 'public');
  const password = randomUUID();

  await t.test('two independent sandboxes can seed the same synthetic accounts', async () => {
    const first = await createTestSchema(pool);
    const second = await createTestSchema(pool);
    const { accounts, pod } = await initializeSandboxFixtures(pool, first, password);
    await initializeSandboxFixtures(pool, second, password);
    const expected = { users: 3, customer_profiles: 3, wallets: 3, customer_friend_requests: 2, pods: 1 };
    assert.deepEqual(await fixtureCounts(pool, first), expected);
    assert.deepEqual(await fixtureCounts(pool, second), expected);
    assert.deepEqual(await fixtureCounts(pool, 'public'), publicBefore);
    const { rows } = await pool.query(`SELECT customer_id, balance FROM ${first}.wallets`);
    assert.deepEqual(rows.map(({ customer_id }) => customer_id).sort(), accounts.map(({ id }) => id).sort());
    assert.ok(rows.every(({ balance }) => Number(balance) === 100000));
    const { rows: [storedPod] } = await pool.query(`SELECT capacity, status FROM ${first}.pods WHERE id = $1`, [pod.id]);
    assert.deepEqual(storedPod, { capacity: 3, status: 'AVAILABLE' });

    const dbPath = require.resolve('../src/shared/db/db');
    const authPath = require.resolve('../src/modules/customer-identity/services/authService');
    const previous = { db: require.cache[dbPath], auth: require.cache[authPath], jwt: process.env.JWT_SECRET };
    const client = await pool.connect();
    try {
      await client.query(`SET search_path TO ${first}, public`);
      require.cache[dbPath] = { exports: client };
      delete require.cache[authPath];
      process.env.JWT_SECRET = randomUUID();
      const auth = require(authPath);
      const result = await auth.login({ email: accounts[0].email, password });
      assert.equal(result.user.id, accounts[0].userId);
      assert.equal(result.user.profile.id, accounts[0].id);
      assert.equal(jwt.verify(result.token, process.env.JWT_SECRET).userId, accounts[0].userId);
    } finally {
      if (previous.db) require.cache[dbPath] = previous.db;
      else delete require.cache[dbPath];
      if (previous.auth) require.cache[authPath] = previous.auth;
      else delete require.cache[authPath];
      if (previous.jwt === undefined) delete process.env.JWT_SECRET;
      else process.env.JWT_SECRET = previous.jwt;
      // Discard this connection so the fixture search path cannot leak to other tests.
      client.release(true);
    }
  });

  await t.test('a final pod insert failure rolls back the accounts, wallets and friendships', async () => {
    const schema = await createTestSchema(pool);
    await pool.query(`ALTER TABLE ${schema}.pods ADD CHECK (capacity < 3)`);
    await assert.rejects(initializeSandboxFixtures(pool, schema, password), { code: '23514' });
    assert.deepEqual(await fixtureCounts(pool, schema), { users: 0, customer_profiles: 0, wallets: 0, customer_friend_requests: 0, pods: 0 });
    assert.deepEqual(await fixtureCounts(pool, 'public'), publicBefore);
  });
});
