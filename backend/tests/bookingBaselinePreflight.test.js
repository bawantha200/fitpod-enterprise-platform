const assert = require('node:assert/strict');
const { randomBytes, randomUUID } = require('node:crypto');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const jwt = require('jsonwebtoken');
const { Pool } = require('pg');
const { pgBin, startFixtureDatabase } = require('./fixtures/staffSessionPostgres');
const { initializeSandboxFixtures } = require('./twoRoundSandbox');

const sql = (name) => readFileSync(path.join(__dirname, 'fixtures', 'bookingBaseline.v1.' + name + '.sql'), 'utf8');
const setupRole = 'fitpod_booking_setup';
const runnerRole = 'fitpod_booking_runner';
const migrations = [
  '20261206_group_wallet_workflows.sql',
  '20261207_two_round_group_bookings.sql',
  '20261208_automatic_group_round_two.sql',
  '20261209_group_booking_shared_deadline.sql',
  '20261210_paid_booking_refunds.sql',
  '20261211_allow_wallet_refund_credits.sql',
];

const guardFootprint = {
  booking_settings: 'id timezone availability_interval_minutes hold_duration_minutes changeover_duration_minutes',
  booking_durations: 'id duration_minutes display_label sort_order is_active',
  operating_hours: 'weekday open_time close_time is_active',
  cleaning_windows: 'weekday start_time end_time is_active',
  booking_pricing_rules: 'id rule_name start_time end_time price_per_hour is_default is_active applicable_days created_at',
  booking_schedule_exceptions: 'exception_date is_closed open_time close_time',
  bookings: 'id customer_id pod_id start_time end_time hold_expires_at total_amount payment_status status deleted_at',
  pods: 'id status deleted_at name',
  booking_price_breakdowns: 'booking_id pricing_rule_id rule_name_snapshot segment_start_time segment_end_time duration_minutes price_per_hour segment_amount',
  customer_profiles: 'id user_id',
};
const fixtures = ['users', 'customer_profiles', 'wallets', 'payments', 'wallet_transactions', 'pods',
  'bookings', 'booking_participants', 'booking_price_breakdowns', 'booking_passcodes'];
const counts = async (db, schema, tables) => (await db.query(
  'SELECT ' + tables.map(table => `(SELECT count(*)::int FROM ${schema}.${table}) AS ${table}`).join(', ')
)).rows[0];

async function loginPool(admin, role) {
  const password = randomBytes(32).toString('hex');
  // Both the role and password come from this file, and the password is hex.
  await admin.query(`ALTER ROLE ${role} PASSWORD '${password}'`);
  return new Pool({
    host: '127.0.0.1', port: admin.options.port, database: 'postgres', ssl: false,
    user: role, password, connectionTimeoutMillis: 3000, max: 5, application_name: 'fitpod-local-baseline-preflight',
  });
}

async function verifySeedAndGrants(setup, runner) {
  const { rows } = await runner.query("SELECT table_name, column_name FROM information_schema.columns WHERE table_schema = 'public'");
  for (const [table, columns] of Object.entries(guardFootprint)) {
    for (const column of columns.split(' ')) assert.ok(rows.some(row => row.table_name === table && row.column_name === column), table + '.' + column);
  }
  assert.ok(!rows.some(row => row.table_name === 'booking_participants' && row.column_name === 'accepted_at'));

  const customers = await runner.query(`SELECT p.id, u.email, u.password_hash FROM public.customer_profiles p
    JOIN public.users u ON u.id = p.user_id WHERE u.user_type = 'CUSTOMER' AND u.account_status = 'ACTIVE'
    AND u.deleted_at IS NULL ORDER BY p.id`);
  assert.deepEqual(customers.rows.map(row => row.email), ['baseline-a@fitpod.test', 'baseline-b@fitpod.test', 'baseline-c@fitpod.test']);
  assert.ok(customers.rows.every(row => row.password_hash === '!disabled'));
  const settings = await runner.query('SELECT timezone FROM public.booking_settings WHERE id = 1');
  assert.deepEqual(settings.rows, [{ timezone: 'Asia/Colombo' }]);
  const duration = await runner.query('SELECT id FROM public.booking_durations WHERE is_active AND duration_minutes = 60');
  assert.equal(duration.rowCount, 1);
  const hours = await runner.query('SELECT weekday FROM public.operating_hours WHERE is_active ORDER BY weekday');
  assert.deepEqual(hours.rows.map(row => row.weekday), [0, 1, 2, 3, 4, 5, 6]);
  const pricing = await runner.query('SELECT price_per_hour, applicable_days FROM public.booking_pricing_rules WHERE is_active AND is_default');
  assert.deepEqual(pricing.rows, [{ price_per_hour: '1500.00', applicable_days: [0, 1, 2, 3, 4, 5, 6] }]);

  const roles = await runner.query(`SELECT rolname, rolsuper, rolcreaterole, rolcreatedb, rolbypassrls FROM pg_roles
    WHERE rolname IN ($1, $2) ORDER BY rolname`, [runnerRole, setupRole]);
  assert.deepEqual(roles.rows.map(row => row.rolname), [runnerRole, setupRole]);
  assert.ok(roles.rows.every(row => !row.rolsuper && !row.rolcreaterole && !row.rolcreatedb && !row.rolbypassrls));
  assert.equal((await setup.query("SELECT tableowner FROM pg_tables WHERE schemaname = 'public' AND tablename = 'bookings'")).rows[0].tableowner, setupRole);
  await assert.rejects(setup.query('CREATE SCHEMA unexpected_setup_namespace'), { code: '42501' });
  await assert.rejects(runner.query('CREATE TABLE public.should_be_denied (id integer)'), { code: '42501' });
  assert.equal((await runner.query('SELECT current_user AS name')).rows[0].name, runnerRole);
  const allowed = new Set(['pods:INSERT', 'pods:DELETE', 'bookings:INSERT', 'bookings:DELETE',
    'booking_price_breakdowns:INSERT', 'booking_price_breakdowns:DELETE']);
  const writes = await runner.query(`SELECT table_name, privilege_type FROM information_schema.table_privileges
    WHERE table_schema = 'public' AND grantee = current_user AND privilege_type <> 'SELECT'`);
  assert.deepEqual(new Set(writes.rows.map(row => row.table_name + ':' + row.privilege_type)), allowed);
  const updates = await runner.query(`SELECT table_name || '.' || column_name AS target
    FROM information_schema.column_privileges
    WHERE table_schema = 'public' AND grantee = current_user AND privilege_type = 'UPDATE' ORDER BY target`);
  assert.deepEqual(updates.rows.map(row => row.target), ['booking_participants.status', 'bookings.status', 'bookings.updated_at', 'pods.id']);
  for (const table of ['users', 'customer_profiles', 'wallets', 'wallet_transactions', 'payments', 'revoked_auth_sessions']) {
    await assert.rejects(runner.query(`DELETE FROM public.${table} WHERE false`), { code: '42501' });
    await assert.rejects(runner.query(`INSERT INTO public.${table} DEFAULT VALUES`), { code: '42501' });
  }
  return { customerId: customers.rows[0].id, durationId: duration.rows[0].id };
}

async function verifyPublicHold(runner, identity, { customerId, durationId }) {
  const appDb = require('../src/shared/db/db');
  const pools = require('../src/shared/db/bookingPools');
  const getBookingPool = pools.getBookingPool;
  const connect = appDb.connect;
  // Exercise the separate identity lock used by the production booking pool.
  pools.getBookingPool = () => runner;
  appDb.connect = identity.connect.bind(identity);
  try {
    await verifyHoldWithPools(runner, { customerId, durationId });
  } finally {
    pools.getBookingPool = getBookingPool;
    appDb.connect = connect;
  }
}

async function verifyHoldWithPools(runner, { customerId, durationId }) {
  const appDb = require('../src/shared/db/db');
  const repository = require('../src/modules/booking/repositories/bookingRepository');
  const service = require('../src/modules/booking/services/bookingService');
  const { rows: [pod] } = await runner.query("INSERT INTO public.pods (name, status) VALUES ('Local schema preflight', 'AVAILABLE') RETURNING id, capacity");
  const query = appDb.query;
  try {
    appDb.query = runner.query.bind(runner);
    assert.match(pod.id, /^[a-f0-9-]{36}$/);
    assert.equal(pod.capacity, 3);
    const { rows: [{ date }] } = await runner.query("SELECT ((now() AT TIME ZONE 'Asia/Colombo')::date + 1)::text AS date");
    const { slots } = await service.getBookingAvailability({ date, podId: pod.id, durationId }, {
      repository: { getAvailabilitySnapshot: (query) => repository.getAvailabilitySnapshot(query, runner) },
    });
    assert.ok(slots.length >= 48);
    assert.equal(slots[0].price, 1500);
    const { startTime, endTime } = slots[0];
    const segment = { ruleName: 'Synthetic default rate', startTime, endTime, durationMinutes: 60, pricePerHour: '1500.00' };
    const hold = (amount) => repository.createBookingHold({
      customerId, podId: pod.id, startTime, bookingType: 'SOLO',
      validateAndPrice: async () => ({ endTime, totalAmount: '1500.00', pricingSegments: [{ ...segment, amount }] }),
    }, runner);
    await assert.rejects(hold('invalid-money'), { code: '22P02' });
    assert.deepEqual(await counts(runner, 'public', ['bookings', 'booking_price_breakdowns']), { bookings: 0, booking_price_breakdowns: 0 });
    const booking = await hold('1500.00');
    assert.equal(booking.status, 'PENDING');
    assert.equal(booking.total_amount, '1500.00');
    const { rows: [timing] } = await runner.query(`SELECT
      abs(extract(epoch FROM hold_expires_at - created_at) - 300) < 0.01 AS hold_starts_at_creation,
      created_at >= updated_at AS creation_at_or_after_transaction_start
      FROM public.bookings WHERE id = $1`, [booking.id]);
    assert.deepEqual(timing, { hold_starts_at_creation: true, creation_at_or_after_transaction_start: true });
    await assert.rejects(runner.query("UPDATE public.bookings SET status = 'INVALID' WHERE id = $1", [booking.id]), { code: '23514' });
  } finally {
    appDb.query = query;
    await runner.query(`DELETE FROM public.booking_price_breakdowns WHERE booking_id IN
      (SELECT id FROM public.bookings WHERE pod_id = $1)`, [pod.id]);
    await runner.query('DELETE FROM public.bookings WHERE pod_id = $1', [pod.id]);
    await runner.query('DELETE FROM public.pods WHERE id = $1', [pod.id]);
  }
}

async function cloneTables(db, tables) {
  for (const table of tables) await db.query(`CREATE TABLE ${table} (LIKE public.${table} INCLUDING ALL)`);
  await db.query(`CREATE TABLE customer_friend_requests AS SELECT sender_customer_id, receiver_customer_id,
    status, deleted_at FROM public.customer_friend_requests WITH NO DATA`);
}

async function verifyGroupClone(runner) {
  const db = await runner.connect();
  try {
    await db.query('CREATE SCHEMA group_stage_local_preflight; SET search_path TO group_stage_local_preflight, public');
    await cloneTables(db, ['pods', 'bookings', 'booking_participants', 'booking_price_breakdowns']);
    await db.query(`
      ALTER TABLE bookings ADD FOREIGN KEY (pod_id) REFERENCES pods(id),
        ADD FOREIGN KEY (customer_id) REFERENCES public.customer_profiles(id);
      ALTER TABLE booking_participants ADD FOREIGN KEY (booking_id) REFERENCES bookings(id),
        ADD FOREIGN KEY (customer_id) REFERENCES public.customer_profiles(id);
      ALTER TABLE booking_price_breakdowns ADD FOREIGN KEY (booking_id) REFERENCES bookings(id)`);
    assert.equal((await db.query(`SELECT count(*)::int AS count FROM pg_constraint
      WHERE connamespace = 'group_stage_local_preflight'::regnamespace AND contype = 'f'`)).rows[0].count, 5);
    await db.query('DROP SCHEMA group_stage_local_preflight CASCADE');
  } finally {
    db.release(true);
  }
}

async function verifyMigrationReplay(t, db, schema) {
  for (const [index, file] of migrations.entries()) {
    try {
      await db.query(readFileSync(path.join(__dirname, '..', 'migrations', file), 'utf8'));
    } catch (error) {
      await db.query('ROLLBACK');
      throw new Error(file + ' failed', { cause: error });
    }
    const column = await db.query(`SELECT data_type FROM information_schema.columns
      WHERE table_schema = $1 AND table_name = 'booking_participants' AND column_name = 'accepted_at'`, [schema]);
    assert.deepEqual(column.rows, index < 3 ? [] : [{ data_type: 'timestamp with time zone' }]);
    t.diagnostic(file + ' applied');
  }
  const sequences = await db.query(`SELECT schemaname, sequencename, sequenceowner FROM pg_sequences
    WHERE schemaname IN ('public', $1)`, [schema]);
  assert.deepEqual(sequences.rows, [{ schemaname: schema, sequencename: 'group_booking_events_id_seq', sequenceowner: runnerRole }]);
  const fk = await db.query(`SELECT count(*)::int AS count FROM pg_constraint f JOIN pg_class target ON target.oid = f.confrelid
    WHERE f.connamespace = $1::regnamespace AND f.contype = 'f' AND target.relnamespace <> $1::regnamespace`, [schema]);
  assert.equal(fk.rows[0].count, 0);
  const indexes = await db.query(`SELECT tablename, indexdef FROM pg_indexes WHERE schemaname = $1`, [schema]);
  assert.ok(indexes.rows.some(row => row.tablename === 'bookings' && row.indexdef.includes('(pod_id, start_time)') && row.indexdef.includes('WHERE')));
  assert.ok(indexes.rows.some(row => row.tablename === 'booking_participants' && row.indexdef.includes('UNIQUE') && row.indexdef.includes('(booking_id, customer_id)')));
  const ledgerCheck = await db.query(`SELECT pg_get_constraintdef(oid) AS rule FROM pg_constraint
    WHERE conrelid = 'wallet_transactions'::regclass AND conname = 'wallet_transactions_transaction_type_check'`);
  assert.match(ledgerCheck.rows[0].rule, /TOPUP.*DEDUCTION.*CREDIT/);
}

async function verifySandboxRows(db, accounts, pod) {
  const [owner, friend] = accounts;
  const { rows: [booking] } = await db.query(`INSERT INTO bookings
    (customer_id, pod_id, booking_type, start_time, end_time, total_amount)
    VALUES ($1, $2, 'SHARED', now(), now() + interval '1 hour', 123.45) RETURNING id`, [owner.id, pod.id]);
  const participant = (status) => db.query(`INSERT INTO booking_participants (booking_id, customer_id, status, split_amount)
    VALUES ($1, $2, $3, 123.45) RETURNING id, accepted_at`, [booking.id, friend.id, status]);
  await assert.rejects(participant('INVALID'), { code: '23514' });
  const { rows: [member] } = await participant('ACCEPTED');
  assert.equal(member.accepted_at, null);
  await assert.rejects(participant('ACCEPTED'), { code: '23505' });
  await db.query('UPDATE booking_participants SET accepted_at = clock_timestamp() WHERE id = $1', [member.id]);

  const { rows: [event] } = await db.query(`INSERT INTO group_booking_events
    (booking_id, recipient_id, subject_id, round_number, event_type, payload)
    VALUES ($1, $2, $3, 1, 'GROUP_INITIAL_INVITATION', '{}') RETURNING id`, [booking.id, friend.id, member.id]);
  assert.equal(event.id, '1');

  const wallet = (await db.query('SELECT id, balance FROM wallets WHERE customer_id = $1', [owner.id])).rows[0];
  assert.equal(wallet.balance, '100000.00');
  await assert.rejects(db.query('UPDATE wallets SET balance = -1 WHERE id = $1', [wallet.id]), { code: '23514' });
  await db.query('BEGIN');
  let payment;
  try {
    ({ rows: [payment] } = await db.query(`INSERT INTO payments
      (customer_id, booking_id, payment_type, payment_gateway, amount, merchant_order_id, status, paid_at)
      VALUES ($1, $2, 'BOOKING', 'PAYHERE', 123.45, 'local-preflight-order', 'SUCCESS', now()) RETURNING id`, [owner.id, booking.id]));
    await db.query(`INSERT INTO booking_passcodes (booking_id, passcode_hash, status, valid_from, valid_until)
      VALUES ($1, 'synthetic', 'ACTIVE', now(), now() + interval '1 hour')`, [booking.id]);
    const sameTime = await db.query(`SELECT c.created_at = p.paid_at AS equal FROM booking_passcodes c
      JOIN payments p ON p.booking_id = c.booking_id WHERE p.id = $1`, [payment.id]);
    assert.equal(sameTime.rows[0].equal, true);
    await db.query('COMMIT');
  } catch (error) {
    await db.query('ROLLBACK');
    throw error;
  }
  const { creditCancelledBookingPayments } = require('../src/modules/payments/repositories/paidBookingRefundRepository');
  const applyCredit = (paymentId) => creditCancelledBookingPayments({
    client: db, bookingId: booking.id,
    funding: [{ paymentId, customerId: owner.id, amount: '123.45', currency: 'LKR', originalPaymentMethod: 'PAYHERE' }],
  });
  await db.query('BEGIN');
  try {
    await assert.rejects(applyCredit(randomUUID()), { code: '23503' });
  } finally {
    await db.query('ROLLBACK');
  }
  assert.equal((await db.query('SELECT balance FROM wallets WHERE id = $1', [wallet.id])).rows[0].balance, '100000.00');
  const { rows: [beforeCredit] } = await db.query(`SELECT
    (SELECT count(*)::int FROM wallet_transactions) AS ledger,
    (SELECT count(*)::int FROM booking_payment_refunds) AS refunds`);
  assert.deepEqual(beforeCredit, { ledger: 0, refunds: 0 });

  await db.query('BEGIN');
  try {
    const [receipt] = await applyCredit(payment.id);
    assert.equal(receipt.amount, '123.45');
    assert.deepEqual(await applyCredit(payment.id), [receipt]);
    const ledger = await db.query('SELECT amount, payment_id FROM wallet_transactions WHERE id = $1', [receipt.wallet_transaction_id]);
    assert.deepEqual(ledger.rows, [{ amount: '123.45', payment_id: null }]);
    await db.query('COMMIT');
  } catch (error) {
    await db.query('ROLLBACK');
    throw error;
  }
  assert.equal((await db.query('SELECT balance FROM wallets WHERE id = $1', [wallet.id])).rows[0].balance, '100123.45');
  const duplicate = db.query(`INSERT INTO booking_payment_refunds
    (booking_id, original_payment_id, customer_id, wallet_transaction_id, amount, currency, destination)
    SELECT booking_id, original_payment_id, customer_id, wallet_transaction_id, amount, currency, destination
    FROM booking_payment_refunds WHERE original_payment_id = $1`, [payment.id]);
  await assert.rejects(duplicate, { code: '23505' });
}

async function verifySandbox(t, runner) {
  const schema = 'group_rounds_test_' + randomUUID().replaceAll('-', '');
  const db = await runner.connect();
  try {
    await db.query(`CREATE SCHEMA ${schema}; SET search_path TO ${schema}, public`);
    await cloneTables(db, fixtures);
    assert.deepEqual(await counts(db, schema, ['users', 'customer_profiles', 'wallets']), { users: 0, customer_profiles: 0, wallets: 0 });
    await verifyMigrationReplay(t, db, schema);
    const password = randomUUID();
    await db.query('ALTER TABLE pods ADD CONSTRAINT preflight_capacity CHECK (capacity < 3)');
    await assert.rejects(initializeSandboxFixtures(runner, schema, password), { code: '23514' });
    assert.deepEqual(await counts(db, schema, ['users', 'customer_profiles', 'wallets', 'customer_friend_requests', 'pods']),
      { users: 0, customer_profiles: 0, wallets: 0, customer_friend_requests: 0, pods: 0 });
    await db.query('ALTER TABLE pods DROP CONSTRAINT preflight_capacity');

    const { accounts, pod } = await initializeSandboxFixtures(runner, schema, password);
    const appDb = require('../src/shared/db/db');
    const query = appDb.query;
    const previousJwt = process.env.JWT_SECRET;
    try {
      appDb.query = db.query.bind(db);
      process.env.JWT_SECRET = randomUUID();
      const { login } = require('../src/modules/customer-identity/services/authService');
      const result = await login({ email: accounts[0].email, password });
      assert.equal(result.user.profile.id, accounts[0].id);
      assert.equal(jwt.verify(result.token, process.env.JWT_SECRET).userId, accounts[0].userId);
    } finally {
      appDb.query = query;
      if (previousJwt === undefined) delete process.env.JWT_SECRET;
      else process.env.JWT_SECRET = previousJwt;
    }
    await verifySandboxRows(db, accounts, pod);
    await db.query(`DROP SCHEMA ${schema} CASCADE`);
  } finally {
    db.release(true);
  }
}

test('synthetic booking baseline installs and replays under dedicated local roles', { skip: !pgBin }, async (t) => {
  const admin = await startFixtureDatabase(t, { initialize: async () => {} });
  await admin.query(sql('roles'));
  const setup = await loginPool(admin, setupRole);
  let runner, identity;
  try {
    await setup.query(sql('schema'));
    await setup.query(sql('seed'));
    await setup.query(sql('grants'));
    runner = await loginPool(admin, runnerRole);
    await admin.query(`CREATE ROLE fitpod_fixture_identity LOGIN NOINHERIT;
      GRANT CONNECT ON DATABASE postgres TO fitpod_fixture_identity;
      GRANT USAGE ON SCHEMA public TO fitpod_fixture_identity`);
    await setup.query(`GRANT SELECT (id, email, deleted_at), UPDATE (id) ON public.users TO fitpod_fixture_identity;
      GRANT SELECT (id, user_id) ON public.customer_profiles TO fitpod_fixture_identity`);
    identity = await loginPool(admin, 'fitpod_fixture_identity');
    await assert.rejects(runner.query('SELECT id FROM public.users FOR SHARE'), { code: '42501' });
    await assert.rejects(identity.query('SELECT password_hash FROM public.users'), { code: '42501' });
    const seed = await verifySeedAndGrants(setup, runner);
    t.diagnostic('schema, deterministic seed, guard footprint and role grants verified');
    const publicTables = [...fixtures, 'customer_friend_requests', 'revoked_auth_sessions'];
    const before = await counts(runner, 'public', publicTables);
    assert.deepEqual(before, { ...Object.fromEntries(publicTables.map(table => [table, 0])), users: 3, customer_profiles: 3 });
    await verifyPublicHold(runner, identity, seed);
    await verifyGroupClone(runner);
    await verifySandbox(t, runner);
    assert.deepEqual(await counts(runner, 'public', publicTables), before);
    const remaining = await runner.query("SELECT nspname FROM pg_namespace WHERE nspowner = current_user::regrole");
    assert.deepEqual(remaining.rows, []);
  } finally {
    await Promise.all([setup.end(), runner?.end(), identity?.end()]);
  }
});
