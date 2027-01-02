const assert = require('node:assert/strict');
const { execFile } = require('node:child_process');
const { randomBytes, randomUUID } = require('node:crypto');
const { once } = require('node:events');
const fs = require('node:fs/promises');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { promisify } = require('node:util');
const { Client } = require('pg');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { createStaffSessionFixtureSchema } = require('./fixtures/staffSessionPostgres');
const { createAdminBookingRepository } = require('../src/modules/booking-reporting/repositories/adminBookingRepository');
const { createAdminBookingService } = require('../src/modules/booking-reporting/services/adminBookingService');
const { getAvailabilityData } = require('../src/modules/booking/repositories/bookingRepository');
const { getBookingAvailability } = require('../src/modules/booking/services/bookingService');

const pgBin = process.env.FITPOD_ADMIN_BOOKING_PG_BIN;
const exec = promisify(execFile);
const runPostgres = (name, args) => exec(path.join(pgBin, name + (process.platform === 'win32' ? '.exe' : '')), args, {
  windowsHide: true,
  timeout: 35_000,
});

async function startFixtureDatabase(t) {
  const tempRoot = await fs.realpath(os.tmpdir());
  const root = await fs.mkdtemp(path.join(tempRoot, 'fitpod-admin-booking-test-'));
  const directory = path.join(root, 'data');
  const passwordFile = path.join(root, 'test-password');
  const password = randomBytes(24).toString('hex');
  let started = false;
  let client;

  t.after(async () => {
    try {
      if (client) await client.end();
    } finally {
      if (started) await runPostgres('pg_ctl', ['-D', directory, '-m', 'fast', '-w', 'stop']);
      const resolved = await fs.realpath(root);
      if (path.dirname(resolved) !== tempRoot || !path.basename(resolved).startsWith('fitpod-admin-booking-test-')) {
        throw new Error('Unexpected fixture directory');
      }
      await fs.rm(resolved, { recursive: true, force: true, maxRetries: 4 });
    }
  });

  await fs.writeFile(passwordFile, password + '\n', { mode: 0o600 });
  await runPostgres('initdb', [
    '-D', directory, '--username=fitpod_fixture', '--pwfile=' + passwordFile,
    '--auth=scram-sha-256', '--encoding=UTF8', '--locale=C', '--no-sync',
  ]);
  await fs.unlink(passwordFile);

  const probe = net.createServer().listen(0, '127.0.0.1');
  await once(probe, 'listening');
  const port = probe.address().port;
  await new Promise((resolve) => probe.close(resolve));
  try {
    await runPostgres('pg_ctl', [
      '-D', directory, '-l', path.join(root, 'postgres.log'),
      '-o', '-h 127.0.0.1 -p ' + port + ' -c fsync=off', '-w', 'start',
    ]);
    started = true;
  } catch (error) {
    started = await fs.access(path.join(directory, 'postmaster.pid')).then(() => true, () => false);
    throw error;
  }
  client = new Client({
    host: '127.0.0.1', port, user: 'fitpod_fixture', password, database: 'postgres',
    ssl: false, connectionTimeoutMillis: 3000,
  });
  await client.connect();

  // Verify the exact new data directory before issuing any fixture writes.
  const { rows: [actual] } = await client.query('SHOW data_directory');
  assert.equal(await fs.realpath(actual.data_directory), await fs.realpath(directory));
  await client.query(`
    SET search_path TO pg_temp;
    SET timezone TO 'America/Los_Angeles';
    CREATE TEMP TABLE bookings (
      id uuid, customer_id uuid, pod_id uuid, booking_type text, created_at timestamptz,
      start_time timestamptz, end_time timestamptz, status text, payment_status text,
      total_amount numeric(10, 2), deleted_at timestamptz, hold_expires_at timestamptz,
      cancelled_at timestamptz, cancellation_reason text
    );
    CREATE TEMP TABLE customer_profiles (id uuid, user_id uuid);
    CREATE TEMP TABLE users (id uuid, name text, email text, password_hash text);
    CREATE TEMP TABLE pods (
      id uuid, name text, location text, status text DEFAULT 'AVAILABLE', capacity integer DEFAULT 4, deleted_at timestamptz
    );
    CREATE TEMP TABLE booking_settings (
      id smallint, timezone text, availability_interval_minutes integer, hold_duration_minutes integer,
      changeover_duration_minutes integer, group_booking_expiry_minutes integer
    );
    CREATE TEMP TABLE booking_durations (id uuid, duration_minutes integer, display_label text, is_active boolean, sort_order integer);
    CREATE TEMP TABLE operating_hours (id uuid, weekday integer, open_time time, close_time time, is_active boolean);
    CREATE TEMP TABLE cleaning_windows (id uuid, weekday integer, start_time time, end_time time, is_active boolean, description text);
    CREATE TEMP TABLE booking_schedule_exceptions (id uuid, exception_date date, is_closed boolean, open_time time, close_time time, reason text);
    CREATE TEMP TABLE booking_pricing_rules (
      id uuid, rule_name text, start_time time, end_time time, price_per_hour numeric(10,2),
      is_default boolean, is_active boolean, applicable_days integer[], created_at timestamptz
    );
    CREATE TEMP TABLE booking_participants (
      id uuid, booking_id uuid, customer_id uuid, status text, split_amount numeric(10, 2),
      created_at timestamptz, accepted_at timestamptz
    );
    CREATE TEMP TABLE group_booking_participant_terms (participant_id uuid, removed_reason text);
    CREATE TEMP TABLE group_booking_workflows (
      booking_id uuid, phase text, protocol_version smallint, round_number smallint,
      invitation_expires_at timestamptz, confirmation_expires_at timestamptz, ready_at timestamptz
    );
    CREATE TEMP TABLE group_booking_round_authorizations (participant_id uuid, round_number smallint, amount_cents bigint);
    CREATE TEMP TABLE payments (
      id uuid, booking_id uuid, customer_id uuid, payment_type text, payment_gateway text,
      status text, paid_at timestamptz, amount numeric(10, 2), gateway_transaction_id text
    );
    CREATE TEMP TABLE wallets (id uuid, customer_id uuid);
    CREATE TEMP TABLE wallet_transactions (
      payment_id uuid, transaction_type text, reference_id uuid, amount numeric(10, 2), wallet_id uuid,
      id uuid, description text
    );
    CREATE TEMP TABLE booking_passcodes (
      booking_id uuid, created_at timestamptz, passcode_ciphertext text,
      status text, valid_from timestamptz, valid_until timestamptz
    );
    CREATE TEMP TABLE booking_payment_refunds (
      booking_id uuid, original_payment_id uuid, amount numeric, id uuid, customer_id uuid,
      wallet_transaction_id uuid, currency text, destination text, created_at timestamptz
    );
  `);
  return client;
}

const uid = (group, number) => `${group}000000-0000-4000-8000-${String(number).padStart(12, '0')}`;
const bookingId = (number) => uid('b0', number);
const pod = (number) => uid('a0', number);
const customer = (number) => uid('c0', number);
const payment = (number) => uid('d0', number);
const wallet = (number) => uid('e0', number);
const defaultCreated = '2026-12-11T18:29:59.999999Z';
const future = '2099-12-12T03:00:00Z';

async function startReportingApp(t, client) {
  await createStaffSessionFixtureSchema(client);
  const password = 'reporting fixture password';
  const hash = await bcrypt.hash(password, 4);
  const admin = { id: randomUUID(), email: 'reporting-admin@example.invalid' };
  const cafe = { id: randomUUID(), email: 'reporting-cafe@example.invalid' };
  await client.query("INSERT INTO public.roles VALUES (1, 'ADMIN'), (2, 'CAFE_STAFF')");
  for (const [role, account] of [[1, admin], [2, cafe]]) {
    await client.query("INSERT INTO public.users VALUES ($1, 'STAFF', 'ACTIVE', NULL, 'Reporting Fixture', $2, $3)",
      [account.id, account.email, hash]);
    await client.query('INSERT INTO public.staff_profiles VALUES ($1, $2, $3)', [account.id, role, `REPORT-${role}`]);
  }

  const origin = 'https://admin.example.invalid';
  const settings = {
    STAFF_JWT_SIGNING_KEY: randomBytes(32).toString('base64url'),
    JWT_SECRET: randomBytes(32).toString('hex'),
    ADMIN_PERSISTENT_SESSIONS_ENABLED: 'true',
    ADMIN_PERSISTENT_SESSION_PROTOCOL: 'browser-v1',
    ADMIN_SESSION_ORIGIN: origin,
    FITPOD_TRUSTED_HTTPS_PROXY_IPS: '127.0.0.1',
  };
  const previous = Object.fromEntries(Object.keys(settings).map(key => [key, process.env[key]]));
  const appPath = require.resolve('../src/app');
  const databasePath = require.resolve('../src/shared/db/db');
  const bookingPoolsPath = require.resolve('../src/shared/db/bookingPools');
  const cachedApp = require.cache[appPath];
  const cachedDatabase = require.cache[databasePath];
  const cachedBookingPools = require.cache[bookingPoolsPath];
  const reporting = { queries: 0, fail: false };
  const query = async (statement, values) => {
    const sql = typeof statement === 'string' ? statement : statement.text;
    if (/\b(?:FROM|JOIN)\s+bookings\b/i.test(sql)) {
      reporting.queries++;
      if (reporting.fail) throw new Error('private reporting fixture diagnostic');
    }
    return client.query(statement, values);
  };
  Object.assign(process.env, settings);
  require.cache[databasePath] = { exports: { query, connect: async () => ({ query, release() {} }) } };
  delete require.cache[appPath];
  delete require.cache[bookingPoolsPath];
  let server;
  t.after(async () => {
    if (server) await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    for (const [filename, cached] of [[appPath, cachedApp], [databasePath, cachedDatabase], [bookingPoolsPath, cachedBookingPools]]) {
      if (cached) require.cache[filename] = cached;
      else delete require.cache[filename];
    }
  });
  server = require(appPath).listen(0, '127.0.0.1');
  await once(server, 'listening');
  const base = `http://127.0.0.1:${server.address().port}/api`;
  const sharedHeaders = { Origin: origin, 'X-Forwarded-Proto': 'https', 'X-FitPod-Staff-Request': 'browser-v1' };
  async function login(portal, email) {
    const result = await fetch(`${base}/${portal}/auth/login`, {
      method: 'POST', headers: {
        'Content-Type': 'application/json', ...(portal === 'admin' && sharedHeaders),
      },
      body: JSON.stringify({ email, password }),
    });
    assert.equal(result.status, 200);
    return { ...(await result.json()).data, cookie: result.headers.get('set-cookie')?.split(';')[0] };
  }
  const adminSession = await login('admin', admin.email);
  const cafeSession = await login('cafe', cafe.email);
  return {
    base, reporting, adminSession, cafeSession, sharedHeaders,
    customerToken: jwt.sign({ userId: randomUUID() }, settings.JWT_SECRET, { expiresIn: 60 }),
  };
}
const paidAt = '2026-12-10T12:00:00.123456Z';
const loggedLater = '2026-12-10T12:01:00.123456Z';

async function seed(client) {
  for (let index = 1; index <= 5; index++) {
    const user = uid('f0', index);
    await client.query('INSERT INTO users VALUES ($1, $2, $3, $4)', [
      user, index === 1 ? "Organizer O'Brien%_ fixture" : 'Guest ' + index,
      'fixture' + index + '@example.invalid', 'fixture-private-hash',
    ]);
    await client.query('INSERT INTO customer_profiles VALUES ($1, $2)', [customer(index), user]);
    await client.query('INSERT INTO wallets VALUES ($1, $2)', [wallet(index), customer(index)]);
  }
  await client.query("INSERT INTO pods VALUES ($1, 'Main pod'), ($2, 'Other pod')", [pod(1), pod(2)]);

  const bookings = [
    { number: 1, created: '2026-12-11T18:30:00.123456Z' },
    { number: 2, type: 'SHARED', created: '2026-12-12T18:29:59.999999Z' },
    { number: 3, type: 'SHARED', created: '2026-12-12T18:30:00Z' },
    { number: 4, paymentStatus: 'PENDING' },
    { number: 5, status: 'COMPLETED', start: '2026-12-11T18:30:00Z', amount: '2500.01' },
    { number: 6, status: 'EXPIRED', paymentStatus: 'PENDING', start: '2026-12-12T18:30:00Z' },
    { number: 7, status: 'CANCELLED', start: '2026-12-12T18:29:59.999999Z' },
    { number: 8, status: 'PENDING', paymentStatus: 'PARTIAL', hold: '2020-01-01T00:00:00Z' },
    { number: 9, type: 'SHARED', status: 'PENDING', paymentStatus: 'PENDING', hold: future },
    { number: 10, type: 'SHARED' },
    { number: 11, podIndex: 2, userIndex: 2, status: 'PENDING', paymentStatus: 'FAILED' },
    { number: 12, deleted: '2026-12-01T00:00:00Z', created: '2026-12-12T01:00:00Z' },
    { number: 13, status: 'PENDING', start: '2026-12-11T18:29:59.999999Z' },
    { number: 14, type: 'SHARED', status: 'EXPIRED', paymentStatus: 'PENDING' },
    { number: 15 },
    { number: 16, type: 'SHARED' },
    { number: 17, status: 'CONFIRMED', start: '2020-01-01T00:00:00Z' },
    { number: 18, type: 'SHARED', status: 'PENDING', paymentStatus: 'PENDING', hold: '2020-01-01T00:00:00Z' },
  ];
  for (const {
    number, created = defaultCreated, start = future, type = 'SOLO', status = 'CONFIRMED',
    paymentStatus = 'COMPLETED', amount = '2400.00', podIndex = 1, userIndex = 1,
    deleted = null, hold = null,
  } of bookings) {
    await client.query(`
      INSERT INTO bookings VALUES ($1, $2, $3, $4, $5, $6, $6::timestamptz + interval '1 hour',
        $7, $8, $9, $10, $11)`, [
      bookingId(number), customer(userIndex), pod(podIndex), type, created, start,
      status, paymentStatus, amount, deleted, hold,
    ]);
  }

  let participantId = 0;
  for (const [number, people] of [
    [2, [[1, 'PAID'], [2, 'PAID'], [3, 'ACCEPTED', 'ORGANIZER_CANCELLED']]],
    [3, [[1, 'ACCEPTED'], [2, 'ACCEPTED']]],
    [9, [[1, 'ACCEPTED'], [2, 'PENDING'], [3, 'DECLINED'], [4, 'EXPIRED'], [5, 'ACCEPTED', 'REJECTED']]],
    [14, [[1, 'ACCEPTED'], [2, 'ACCEPTED'], [3, 'PENDING']]],
    [16, [[1, 'PAID'], [2, 'PAID'], [3, 'PAID']]],
    [18, [[1, 'ACCEPTED'], [2, 'PENDING']]],
  ]) {
    for (const [person, status, removed] of people) {
      const id = uid('a1', ++participantId);
      await client.query('INSERT INTO booking_participants VALUES ($1, $2, $3, $4)', [id, bookingId(number), customer(person), status]);
      if (removed) await client.query('INSERT INTO group_booking_participant_terms VALUES ($1, $2)', [id, removed]);
    }
  }

  const addPayment = (id, number, person, gateway, amount, at = paidAt, status = 'SUCCESS') => client.query(
    "INSERT INTO payments VALUES ($1, $2, $3, 'BOOKING', $4, $5, $6, $7, $8)",
    [payment(id), bookingId(number), customer(person), gateway, status, at, amount, gateway === 'PAYHERE' ? 'gateway-' + id : null],
  );
  const addDebit = (id, number, person, amount) => client.query(
    "INSERT INTO wallet_transactions VALUES ($1, 'DEDUCTION', $2, $3, $4)",
    [payment(id), bookingId(number), amount, wallet(person)],
  );
  for (const [id, number, person, amount] of [
    [1, 1, 1, '2400.00'], [2, 2, 1, '1200.00'], [3, 2, 2, '1200.00'], [4, 7, 1, '2400.00'],
    [5, 15, 1, '2400.00'], [6, 16, 1, '1200.00'], [7, 16, 2, '1200.00'],
  ]) {
    await addPayment(id, number, person, 'WALLET', amount);
    await addDebit(id, number, person, amount);
  }
  await addDebit(5, 15, 1, '2400.00');
  await client.query("INSERT INTO wallet_transactions VALUES ($1, 'CREDIT', $2, 2400, $3)", [payment(4), bookingId(7), wallet(1)]);
  await client.query('INSERT INTO booking_payment_refunds VALUES ($1, $2, 2400)', [bookingId(7), payment(4)]);
  await addPayment(8, 3, 1, 'PAYHERE', '2400.00');
  await addPayment(9, 5, 1, 'PAYHERE', '2500.01');
  await addPayment(10, 5, 1, 'PAYHERE', '2500.01', loggedLater);
  await addPayment(11, 6, 1, 'PAYHERE', '2400.00', loggedLater);
  await addPayment(12, 1, 1, 'PAYHERE', '2400.00', loggedLater);
  await addPayment(13, 10, 1, 'PAYHERE', '2400.00', null, 'PENDING');
  await addPayment(14, 13, 1, 'PAYHERE', '2400.00');
  await addPayment(15, 17, 1, 'WALLET', '2400.00');
  await addDebit(15, 17, 2, '2400.00');
  await addPayment(16, 10, 2, 'PAYHERE', '2400.00');
  for (const number of [3, 5, 10, 13]) {
    await client.query('INSERT INTO booking_passcodes VALUES ($1, $2, $3)', [
      bookingId(number), paidAt, 'fixture-private-pass-material',
    ]);
  }
}

async function seedDetails(client) {
  const addCredit = async (index, booking, payer, amount) => {
    const id = uid('a2', index);
    await client.query(`INSERT INTO wallet_transactions
      (id, transaction_type, reference_id, amount, wallet_id, description)
      VALUES ($1, 'CREDIT', $2, $3, $4, 'Booking cancellation refund')`,
    [id, bookingId(booking), amount, wallet(payer)]);
    return id;
  };
  const addRefund = async (index, booking, originalPayment, payer, amount) => {
    const creditId = await addCredit(index, booking, payer, amount);
    await client.query(`INSERT INTO booking_payment_refunds
      (booking_id, original_payment_id, amount, id, customer_id, wallet_transaction_id, currency, destination, created_at)
      VALUES ($1, $2, $3, $4, $5, $6, 'LKR', 'FITPOD_WALLET', $7)`,
    [bookingId(booking), payment(originalPayment), amount, uid('a3', index), customer(payer), creditId, loggedLater]);
  };

  await client.query("UPDATE pods SET location = 'Fixture location' WHERE id = $1", [pod(1)]);
  await client.query("UPDATE bookings SET status = 'CANCELLED', cancelled_at = $1, cancellation_reason = 'Fixture cancellation' WHERE id = ANY($2::uuid[])",
    [loggedLater, [bookingId(2), bookingId(3), bookingId(7)]]);
  await client.query("UPDATE bookings SET status = 'CANCELLED' WHERE id = $1", [bookingId(4)]);
  await client.query("UPDATE bookings SET status = 'CANCELLED', payment_status = 'COMPLETED' WHERE id = $1", [bookingId(17)]);
  await client.query('UPDATE booking_participants SET split_amount = 1200.00, created_at = $1', [paidAt]);
  await client.query('UPDATE booking_participants SET accepted_at = $1 WHERE booking_id = $2 AND customer_id = $3',
    [paidAt, bookingId(9), customer(1)]);
  await client.query("INSERT INTO group_booking_workflows VALUES ($1, 'INVITING', 2, 2, $2, $2, NULL)", [bookingId(9), future]);
  await client.query(`INSERT INTO group_booking_round_authorizations
    SELECT id, 2, 120000 FROM booking_participants WHERE booking_id = $1 AND customer_id = $2`, [bookingId(9), customer(1)]);

  await client.query(`INSERT INTO booking_passcodes VALUES
    ($1, $5, 'fixture-private-pass-material', 'ACTIVE', statement_timestamp() + interval '1 hour', statement_timestamp() + interval '2 hours'),
    ($2, $5, 'fixture-private-pass-material', 'REVOKED', '2020-01-01', '2020-01-02'),
    ($3, $5, 'fixture-private-pass-material', 'ACTIVE', statement_timestamp() - interval '1 hour', statement_timestamp() + interval '1 hour'),
    ($4, $5, 'fixture-private-pass-material', 'REVOKED', '2020-01-01', '2020-01-02')`,
  [bookingId(1), bookingId(2), bookingId(16), bookingId(7), paidAt]);
  await client.query("UPDATE booking_passcodes SET status = 'ACTIVE', valid_from = '2020-01-01', valid_until = '2020-01-02' WHERE booking_id = $1", [bookingId(5)]);

  const soloCredit = await addCredit(1, 7, 1, '2400.00');
  await client.query(`UPDATE booking_payment_refunds SET id = $1, customer_id = $2, wallet_transaction_id = $3,
    currency = 'LKR', destination = 'FITPOD_WALLET', created_at = $4 WHERE booking_id = $5`,
  [uid('a3', 1), customer(1), soloCredit, loggedLater, bookingId(7)]);
  await addRefund(2, 2, 2, 1, '1200.00');
  await addRefund(3, 2, 3, 2, '1200.00');
  // Deliberately conflicting legacy evidence in the unconstrained fixture tables.
  await addRefund(4, 3, 8, 1, '2400.00');
  await addRefund(5, 3, 8, 1, '2400.00');
}

test('Admin reporting executes on PostgreSQL using an isolated temporary cluster', {
  skip: !pgBin && 'Set FITPOD_ADMIN_BOOKING_PG_BIN to local PostgreSQL binaries',
}, async (t) => {
  const client = await startFixtureDatabase(t);
  const service = createAdminBookingService(createAdminBookingRepository(client));
  const ids = ({ items }) => items.map(({ id }) => id);
  const matches = async (filters) => ids(await service.listReservations({ pageSize: 50, ...filters }));

  await t.test('empty summary and empty reservations keep a valid response shape', async () => {
    const { asOf, ...counts } = await service.getSummary({});
    assert.deepEqual(counts, {
      totalBookings: 0, upcomingBookings: 0, completedBookings: 0,
      pendingBookings: 0, cancelledBookings: 0, expiredBookings: 0,
    });
    assert.match(asOf, /^\d{4}-\d{2}-\d{2}T.*\.\d{6}Z$/);
    assert.deepEqual(await service.listReservations({}), { items: [], page: 1, pageSize: 10, filteredTotal: 0 });
  });

  await t.test('an empty dashboard fills both Colombo reporting periods with zeroes', async () => {
    const { asOf, ...report } = await service.getGymDashboard({ from: '2026-12-12', to: '2026-12-13' });
    assert.ok(Number.isFinite(Date.parse(asOf)));
    assert.deepEqual(report, {
      from: '2026-12-12', to: '2026-12-13', previousFrom: '2026-12-10', previousTo: '2026-12-11',
      statuses: {},
      series: ['12', '13'].map((day, index) => ({
        day: '2026-12-' + day, previousDay: '2026-12-' + (10 + index),
        current: 0, previous: 0, completed: 0, previousCompleted: 0,
      })),
    });
    assert.deepEqual(await service.listGymDashboardRecent({ from: report.from, to: report.to }), []);
  });

  await seed(client);
  await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
  try {
    await t.test('summary includes every visible booking and uses persisted lifecycle, independent payment and pod scope', async () => {
      const { asOf, ...counts } = await service.getSummary({});
      assert.deepEqual(counts, {
        totalBookings: 17, upcomingBookings: 6, completedBookings: 1,
        pendingBookings: 5, cancelledBookings: 1, expiredBookings: 2,
      });
      assert.equal((await client.query('SHOW transaction_read_only')).rows[0].transaction_read_only, 'on');
      assert.ok(Number.isFinite(Date.parse(asOf)));
      const other = await service.getSummary({ podId: pod(2) });
      assert.equal(other.pendingBookings, 1);
      assert.equal(other.totalBookings, 1);
      assert.equal(other.upcomingBookings, 0);
      assert.equal((await service.getSummary({ podId: pod(3) })).totalBookings, 0);
    });

    await t.test('UUID, literal customer name and email search are case-insensitive', async () => {
      assert.deepEqual(await matches({ q: bookingId(1).toUpperCase() }), [bookingId(1)]);
      assert.equal((await matches({ q: "o'bRiEn%_" })).length, 16);
      assert.deepEqual(await matches({ q: 'FIXTURE2@EXAMPLE.INVALID' }), [bookingId(11)]);
      assert.deepEqual(await matches({ q: '%_garbage' }), []);
    });

    await t.test('Booked Date and Session Date apply both Colombo midnight boundaries', async () => {
      const day = { from: '2026-12-12', to: '2026-12-12' };
      assert.deepEqual(await matches(day), [bookingId(2), bookingId(1)]);
      assert.deepEqual(await matches({ ...day, dateType: 'sessionStart' }), [bookingId(7), bookingId(5)]);
      assert.deepEqual(await matches({ ...day, q: bookingId(12) }), []);
    });

    await t.test('independent filters all apply before the total and page', async () => {
      const filters = {
        podId: pod(1), q: 'fixture1@', from: '2026-12-12', to: '2026-12-12', status: 'CONFIRMED',
        bookingType: 'SHARED', paymentStatus: 'COMPLETED', paymentMethod: 'WALLET',
      };
      const result = await service.listReservations(filters);
      assert.equal(result.filteredTotal, 1);
      assert.deepEqual(ids(result), [bookingId(2)]);
      assert.deepEqual(await matches({ ...filters, bookingType: 'SOLO' }), [bookingId(1)]);
      for (const variation of [
        { podId: pod(2) }, { q: 'not present' }, { status: 'CANCELLED' },
        { paymentStatus: 'PENDING' }, { paymentMethod: 'PAYHERE' }, { to: '2026-12-13', from: '2026-12-13' },
      ]) assert.deepEqual(await matches({ ...filters, ...variation }), [], JSON.stringify(variation));
    });

    await t.test('stable UUID ties, numeric amount order, and out-of-range pages retain an exact filtered total', async () => {
      const first = await service.listReservations({});
      const second = await service.listReservations({ page: 2 });
      const all = await service.listReservations({ pageSize: 50 });
      assert.equal(first.filteredTotal, 17);
      assert.equal(second.filteredTotal, 17);
      assert.equal(first.items.length, 10);
      assert.equal(second.items.length, 7);
      assert.deepEqual(ids(first).concat(ids(second)), ids(all));
      assert.equal(new Set(ids(all)).size, 17);
      assert.deepEqual(ids(first).slice(0, 4), [3, 2, 1, 18].map(bookingId));
      assert.deepEqual((await matches({ sort: 'totalAmount', direction: 'desc' }))[0], bookingId(5));
      assert.equal((await matches({ sort: 'sessionStart', direction: 'asc' }))[0], bookingId(17));
      assert.deepEqual(await service.listReservations({ page: 99, pageSize: 25 }), {
        items: [], filteredTotal: 17, page: 99, pageSize: 25,
      });
    });

    await t.test('group counts exclude removed and rejected members and preserve unknown historical rosters', async () => {
      const { items } = await service.listReservations({ pageSize: 50 });
      const count = (number) => items.find(({ id }) => id === bookingId(number)).participantCount;
      assert.equal(count(1), 1);
      assert.equal(count(2), 2);
      assert.equal(count(3), 2);
      assert.equal(count(9), 2);
      assert.equal(count(10), null);
      assert.equal(count(14), 2);
      assert.equal(count(18), 1);
    });

    await t.test('methods require settlement evidence and remain separate from attempts, duplicates and refunds', async () => {
      const { items } = await service.listReservations({ pageSize: 50 });
      const method = (number) => items.find(({ id }) => id === bookingId(number)).paymentMethod;
      for (const number of [1, 2, 7]) assert.equal(method(number), 'WALLET');
      for (const number of [3, 5]) assert.equal(method(number), 'PAYHERE');
      for (const number of [4, 6, 8, 9, 10, 13, 15, 16, 17]) assert.equal(method(number), null);
      assert.deepEqual(new Set(await matches({ paymentMethod: 'WALLET' })), new Set([1, 2, 7].map(bookingId)));
      assert.deepEqual(new Set(await matches({ paymentMethod: 'PAYHERE' })), new Set([3, 5].map(bookingId)));
    });

    await t.test('the response keeps decimal and timestamp precision and excludes sensitive evidence', async () => {
      const { items: [item] } = await service.listReservations({ q: bookingId(1) });
      assert.deepEqual(item, {
        id: bookingId(1), customerName: "Organizer O'Brien%_ fixture", customerEmail: 'fixture1@example.invalid',
        podId: pod(1), podName: 'Main pod', createdAt: '2026-12-11T18:30:00.123456Z',
        sessionStart: '2099-12-12T03:00:00.000000Z', sessionEnd: '2099-12-12T04:00:00.000000Z',
        bookingType: 'SOLO', participantCount: 1, totalAmount: '2400.00',
        status: 'CONFIRMED', paymentStatus: 'COMPLETED', paymentMethod: 'WALLET',
      });
      assert.doesNotMatch(JSON.stringify(await service.listReservations({ pageSize: 50 })), /fixture-private|gateway-\d/);
    });
  } finally {
    await client.query('ROLLBACK');
  }

  await seedDetails(client);
  await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
  const details = (number) => service.getDetails(bookingId(number));
  try {
    await t.test('details are a read-only projection and distinguish existing, missing and deleted bookings', async () => {
      assert.equal(await details(99), null);
      assert.equal(await details(12), null);
      assert.equal((await client.query('SHOW transaction_read_only')).rows[0].transaction_read_only, 'on');
      const row = await details(1);
      assert.equal(row.customer.customerProfileId, customer(1));
      assert.equal(row.customer.role, 'CUSTOMER');
      assert.equal(row.podLocation, 'Fixture location');
      assert.equal(row.durationMinutes, 60);
      assert.equal(row.totalAmount, '2400.00');
      assert.equal(row.currency, 'LKR');
      assert.equal(row.createdAt, '2026-12-11T18:30:00.123456Z');
      assert.match(row.asOf, /\.\d{6}Z$/);
      assert.deepEqual(row.participants, []);
      assert.equal(row.groupWorkflow, null);
      assert.equal(row.participantCount, 1);
      assert.equal(row.payment.method, 'WALLET');
      assert.equal(row.payment.settledAt, paidAt);
      assert.equal(row.payment.collectedAmount, '2400.00');
      assert.equal(row.payment.records[0].payerCustomerProfileId, customer(1));
      assert.doesNotMatch(JSON.stringify(row), /fixture-private|gateway-\d/);
    });
    await t.test('group details keep complete history while counting only eligible participants', async () => {
      const row = await details(9);
      assert.equal(row.customer.role, 'ORGANIZER');
      assert.equal(row.groupWorkflow.roundNumber, 2);
      assert.equal(row.groupWorkflow.phase, 'INVITING');
      assert.equal(row.holdActive, true);
      assert.equal(row.participantCount, 2);
      assert.equal(row.participants.length, 5);
      const [organizer, pending, declined, expired, removed] = row.participants;
      assert.equal(organizer.role, 'ORGANIZER');
      assert.equal(organizer.acceptedAt, paidAt);
      assert.equal(organizer.agreedAmount, '1200.00');
      assert.equal(organizer.collectedAmount, null);
      assert.equal(pending.role, 'MEMBER');
      assert.equal(pending.includedInParticipantCount, true);
      assert.equal(pending.agreedAmount, null);
      assert.equal(pending.recordedShareAmount, '1200.00');
      assert.equal(declined.participationStatus, 'DECLINED');
      assert.equal(declined.rejectedAt, null);
      assert.equal(expired.participationStatus, 'EXPIRED');
      assert.equal(removed.removedReason, 'REJECTED');
      assert.ok([declined, expired, removed].every((member) => !member.includedInParticipantCount));
      assert.equal((await details(10)).participantCount, null);
      assert.equal((await details(14)).participantCount, 2);
      const elapsed = await details(18);
      assert.equal(elapsed.status, 'PENDING');
      assert.equal(elapsed.holdActive, false);
      assert.equal(elapsed.participantCount, 1);
    });
    await t.test('PayHere attribution separates verified settlement from late and conflicting successes', async () => {
      const completed = await details(5);
      assert.equal(completed.status, 'COMPLETED');
      assert.equal(completed.payment.method, 'PAYHERE');
      assert.equal(completed.payment.collectedAmount, '2500.01');
      assert.equal(completed.payment.records.length, 1);
      assert.equal(completed.payment.settledAt, paidAt);
      assert.equal(completed.payment.hasUnattributedPayHereSuccess, true);
      const late = await details(6);
      assert.equal(late.status, 'EXPIRED');
      assert.equal(late.payment.evidenceStatus, 'UNVERIFIED');
      assert.equal(late.payment.hasUnattributedPayHereSuccess, true);
      for (const number of [6, 10, 13, 15, 16, 17]) {
        const row = await details(number);
        assert.equal(row.payment.method, null);
        assert.equal(row.payment.collectedAmount, null);
        assert.deepEqual(row.payment.records, []);
      }
    });
    await t.test('paid cancellations expose verified Solo and Group wallet refunds independently of collections', async () => {
      for (const [number, paymentCount] of [[7, 1], [2, 2]]) {
        const row = await details(number);
        assert.equal(row.cancellation.type, 'PAID');
        assert.equal(row.cancellation.cancelledAt, loggedLater);
        assert.equal(row.payment.status, 'COMPLETED');
        assert.equal(row.payment.collectedAmount, '2400.00');
        assert.equal(row.payment.records.length, paymentCount);
        assert.equal(row.refund.destination, 'FITPOD_WALLET');
        assert.equal(row.refund.processingStatus, 'CREDITED');
        assert.equal(row.refund.totalRefundedAmount, '2400.00');
        assert.equal(row.refund.records.length, paymentCount);
      }
      const group = await details(2);
      assert.equal(group.participants[0].collectedAmount, '1200.00');
      assert.equal(group.participants[0].refundedAmount, '1200.00');
      assert.equal(group.participants[2].refundedAmount, null);
    });
    await t.test('duplicate or missing refund evidence does not imply a refund or inflate totals', async () => {
      const duplicate = await details(3);
      assert.equal(duplicate.payment.method, 'PAYHERE');
      assert.equal(duplicate.payment.collectedAmount, '2400.00');
      assert.equal(duplicate.refund.evidenceStatus, 'UNVERIFIED');
      assert.equal(duplicate.refund.totalRefundedAmount, null);
      assert.deepEqual(duplicate.refund.records, []);
      const unpaid = await details(4);
      assert.equal(unpaid.cancellation.type, 'UNPAID');
      assert.equal(unpaid.cancellation.cancelledAt, null);
      assert.equal(unpaid.refund.evidenceStatus, 'NOT_APPLICABLE');
      assert.equal((await details(17)).refund.evidenceStatus, 'UNVERIFIED');
    });
    await t.test('Access Pass metadata derives time status and preserves revocation precedence', async () => {
      for (const [number, expected] of [
        [1, 'SCHEDULED'], [16, 'ACTIVE'], [5, 'EXPIRED'], [7, 'REVOKED'], [4, 'NOT_ISSUED'],
      ]) {
        const row = await details(number);
        assert.equal(row.accessPass.effectiveStatus, expected);
        assert.equal(row.accessPass.exists, expected !== 'NOT_ISSUED');
        assert.deepEqual(Object.keys(row.accessPass), ['exists', 'persistedStatus', 'effectiveStatus', 'validFrom', 'issuedAt', 'validUntil']);
        assert.doesNotMatch(JSON.stringify(row), /fixture-private|gateway-\d/);
      }
    });
  } finally {
    await client.query('ROLLBACK');
  }
  await client.query(`
    INSERT INTO booking_settings VALUES (1, 'Asia/Colombo', 15, 5, 15, 10);
    INSERT INTO booking_durations VALUES
      ('a0000000-0000-4000-8000-000000000060', 60, '60 minutes', true, 1),
      ('a0000000-0000-4000-8000-000000000090', 90, '90 minutes', true, 2),
      ('a0000000-0000-4000-8000-000000000030', 30, '30 minutes', false, 3);
    INSERT INTO operating_hours
      SELECT NULL, day, '05:00'::time, CASE WHEN day = 5 THEN '15:00'::time ELSE '14:00'::time END, true
      FROM generate_series(0, 6) day;
    INSERT INTO cleaning_windows VALUES
      ('a0000000-0000-4000-8000-000000000021', 6, '07:00', '07:30', true, 'Configured window'),
      ('a0000000-0000-4000-8000-000000000022', 6, '23:30', '24:00', true, 'Midnight boundary');
    INSERT INTO booking_schedule_exceptions VALUES
      ('a0000000-0000-4000-8000-000000000012', '2099-12-12', false, '04:00', '12:00', 'Special opening'),
      ('a0000000-0000-4000-8000-000000000013', '2099-12-13', true, NULL, NULL, 'Holiday closure');
    INSERT INTO booking_pricing_rules VALUES
      ('a0000000-0000-4000-8000-000000000001', 'Default', NULL, NULL, 1200.00, true, true,
        ARRAY[0,1,2,3,4,5,6], '2020-01-01T00:00Z');
  `);
  await client.query("UPDATE pods SET status = 'MAINTENANCE' WHERE id = $1", [pod(2)]);
  await client.query("INSERT INTO pods (id, name, deleted_at) VALUES ($1, 'Deleted pod', statement_timestamp())", [pod(3)]);
  for (const [number, start, end, status, paymentStatus, hold] of [
    [19, '2099-12-11T18:15:00Z', '2099-12-11T18:40:00Z', 'CONFIRMED', 'COMPLETED', null],
    [20, '2099-12-11T18:08:00Z', '2099-12-11T18:30:00Z', 'CONFIRMED', 'COMPLETED', null],
    [21, '2099-12-12T05:00:00Z', '2099-12-12T06:00:00Z', 'PENDING', 'PENDING', future],
    [22, '2099-12-12T05:00:00Z', '2099-12-12T06:00:00Z', 'CANCELLED', 'COMPLETED', null],
    [23, '2099-12-12T05:00:00Z', '2099-12-12T06:00:00Z', 'EXPIRED', 'PENDING', null],
  ]) {
    await client.query(`INSERT INTO bookings
      (id, customer_id, pod_id, booking_type, created_at, start_time, end_time, status, payment_status, total_amount, hold_expires_at)
      VALUES ($1, $2, $3, 'SOLO', '2026-12-01T00:00:00Z', $4, $5, $6, $7, 2400.00, $8)`,
    [bookingId(number), customer(1), pod(1), start, end, status, paymentStatus, hold]);
  }

  await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
  try {
    await t.test('calendar snapshot is one parameterized read and excludes canceled, expired and deleted bookings', async () => {
      const queries = [];
      const calendarService = createAdminBookingService(createAdminBookingRepository({
        query(...args) {
          queries.push(args);
          return client.query(...args);
        },
      }));
      const calendar = await calendarService.getCalendar({ podId: pod(1), date: '2099-12-12', view: 'week' });
      assert.equal(queries.length, 1);
      assert.deepEqual(queries[0][1], [pod(1), '2099-12-07', '2099-12-13', 'Asia/Colombo']);
      assert.doesNotMatch(queries[0][0], /customerEmail|gateway_transaction|passcode|password_hash|FOR UPDATE/);
      assert.deepEqual(calendar.days.map(({ date }) => date), [
        '2099-12-07', '2099-12-08', '2099-12-09', '2099-12-10', '2099-12-11', '2099-12-12', '2099-12-13',
      ]);
      assert.equal(calendar.durations.length, 2);
      assert.equal(calendar.days[4].operatingHours[0].closeTime, '15:00:00');
      const day = calendar.days[5];
      assert.equal(day.operatingHours[0].openTime, '04:00:00');
      assert.equal(day.scheduleException.reason, 'Special opening');
      assert.equal(day.cleaningWindows[1].endTime, '2099-12-12T18:30:00.000000Z');
      assert.ok(day.events.some(({ id, sessionStart }) => id === bookingId(19) && sessionStart === '2099-12-11T18:15:00.000000Z'));
      for (const number of [12, 20, 22, 23]) assert.ok(!day.events.some(({ id }) => id === bookingId(number)));
      assert.ok(day.changeoverBuffers.some(({ bookingId: id, startTime }) => id === bookingId(20) && startTime === '2099-12-11T18:30:00.000Z'));
      assert.ok(day.events.some(({ id, effectiveState }) => id === bookingId(21) && effectiveState === 'ACTIVE_HOLD'));
      assert.ok(day.events.some(({ id, bookingType, effectiveState }) => id === bookingId(9) && bookingType === 'SHARED' && effectiveState === 'ACTIVE_HOLD'));
      assert.ok(day.events.some(({ id, effectiveState, blocksAvailability }) => id === bookingId(8) && effectiveState === 'ELAPSED_HOLD' && !blocksAvailability));
      assert.equal(new Set(day.events.map(({ id }) => id)).size, day.events.length);
      assert.deepEqual(calendar.days[6].operatingHours, []);
      assert.ok(calendar.days[6].availableSlots.every(({ slots }) => slots.length === 0));
    });

    await t.test('real PostgreSQL Admin slots agree with customer queries at the same clock and database snapshot', async () => {
      const calendar = await service.getCalendar({ podId: pod(1), date: '2099-12-12' });
      assert.equal((await client.query('SHOW transaction_read_only')).rows[0].transaction_read_only, 'on');
      for (const group of calendar.days[0].availableSlots) {
        const customerResult = await getBookingAvailability({
          podId: pod(1), date: calendar.date, durationId: group.durationId,
        }, {
          now: new Date(calendar.asOf),
          repository: { getAvailabilitySnapshot: (options) => getAvailabilityData({ ...options, executor: client }) },
        });
        assert.deepEqual(group.slots.map(({ startTime, endTime }) => [startTime, endTime]),
          customerResult.slots.map(({ startTime, endTime }) => [startTime, endTime]));
      }
    });

    await t.test('PostgreSQL and the slot engine keep valid boundary dates on the requested Colombo schedule', async () => {
      const repository = createAdminBookingRepository(client);
      const bounds = await repository.getCalendarSnapshot({
        podId: pod(1), startDate: '0100-01-01', endDate: '0100-01-01', timezone: 'Asia/Colombo',
      });
      assert.equal(bounds.days[0].start, '0099-12-31T18:40:36.000000Z');
      assert.equal(bounds.days[0].end, '0100-01-01T18:40:36.000000Z');

      const early = await service.getCalendar({ podId: pod(1), date: '0100-01-02' });
      const [earlyDay] = early.days;
      assert.equal(earlyDay.date, '0100-01-02');
      assert.equal(earlyDay.cleaningWindows[0].startTime, '0100-01-02T01:40:36.000000Z');
      assert.equal(earlyDay.cleaningWindows[1].endTime, '0100-01-02T18:40:36.000000Z');
      assert.deepEqual(earlyDay.unavailableIntervals, [{
        startTime: new Date(earlyDay.cleaningWindows[0].startTime).toISOString(),
        endTime: new Date(earlyDay.cleaningWindows[0].endTime).toISOString(),
      }]);
      assert.ok(earlyDay.availableSlots.every(({ slots }) => slots.length === 0));

      const last = await service.getCalendar({ podId: pod(1), date: '9999-12-30' });
      const [lastDay] = last.days;
      assert.equal(lastDay.date, '9999-12-30');
      for (const { slots } of lastDay.availableSlots) {
        assert.equal(slots[0].startTime, '9999-12-29T23:30:00.000Z');
        assert.ok(slots.every(({ endTime }) => endTime < '9999-12-30T18:30:00.000Z'));
      }
    });

    await t.test('missing and soft-deleted pods are absent while current maintenance returns no slots', async () => {
      assert.equal(await service.getCalendar({ podId: pod(3), date: '2099-12-12' }), null);
      assert.equal(await service.getCalendar({ podId: pod(4), date: '2099-12-12' }), null);
      const calendar = await service.getCalendar({ podId: pod(2), date: '2099-12-12' });
      assert.equal(calendar.pod.status, 'MAINTENANCE');
      assert.equal(calendar.days[0].operationallyAvailable, false);
      assert.ok(calendar.days[0].availableSlots.every(({ slots }) => slots.length === 0));
    });
  } finally {
    await client.query('ROLLBACK');
  }
  await t.test('export previews and downloads respect exact Colombo date edges across booking and session dates', async () => {
    const repo = createAdminBookingRepository(client);
    const date = { from: '2026-12-12', to: '2026-12-12' };
    for (const [dateType, ids] of [['createdAt', [2, 1]], ['sessionStart', [7, 5]]]) {
      const filters = { ...date, dateType };
      const preview = await service.previewExport(filters);
      assert.equal(preview.matchingCount, 2);
      assert.equal(preview.exportable, true);
      const data = await repo.getExportRecords(filters, 10_000);
      assert.equal(Number(data.matching_count), data.records.length);
      assert.deepEqual(data.records.map(({ id }) => id), ids.map(bookingId));
    }
    const booked = await repo.getExportRecords({ ...date, dateType: 'createdAt' }, 10_000);
    assert.equal(booked.records[0].createdAt, '2026-12-12 23:59:59.999999');
    assert.equal(booked.records[1].createdAt, '2026-12-12 00:00:00.123456');
    assert.equal(booked.records[0].participantCount, 2);
    assert.equal(booked.records[0].bookingType, 'SHARED');
    assert.equal(booked.records[0].paymentMethod, 'WALLET');
    assert.equal(booked.records[0].status, 'CANCELLED');
    assert.equal(booked.records[0].paymentStatus, 'COMPLETED');
    const session = await repo.getExportRecords({ ...date, dateType: 'sessionStart' }, 10_000);
    assert.equal(session.records[0].sessionStart, '2026-12-12 23:59:59.999999');
    assert.equal(session.records[1].sessionStart, '2026-12-12 00:00:00.000000');
    assert.equal(session.records[1].paymentMethod, 'PAYHERE');
    assert.equal(session.records[1].totalAmount, '2500.01');
    const { csv } = await service.downloadExport({ ...date, dateType: 'sessionStart' });
    assert.match(csv, /"2500\.01","Completed","Paid","PayHere"\r\n/);
    assert.match(csv, /"2400\.00","Cancelled","Paid","FitPod Wallet"\r\n/);
    assert.doesNotMatch(csv, /example\.invalid|PRIVATE|gateway-\d|fixture-private/i);
    const empty = { ...date, dateType: 'createdAt', from: '2031-01-01', to: '2031-01-01' };
    assert.equal((await service.previewExport(empty)).matchingCount, 0);
    await assert.rejects(service.downloadExport(empty), /no bookings/i);
  });

  await t.test('export preserves deterministic list ordering and verified data across pods and lifecycle states', async () => {
    const repo = createAdminBookingRepository(client);
    const dates = { dateType: 'createdAt', from: '2026-12-11', to: '2026-12-13' };
    const data = await repo.getExportRecords(dates, 10_000);
    const { items, filteredTotal } = await service.listReservations({ ...dates, pageSize: 50 });
    assert.equal(Number(data.matching_count), filteredTotal);
    assert.equal(new Set(data.records.map(({ id }) => id)).size, data.records.length);
    assert.deepEqual(data.records.map(({ id }) => id), items.map(({ id }) => id));
    for (const [index, row] of data.records.entries()) {
      assert.equal(row.paymentMethod, items[index].paymentMethod);
      assert.equal(row.participantCount, items[index].participantCount);
      assert.equal(row.totalAmount, items[index].totalAmount);
      assert.equal(row.podName, items[index].podName);
      assert.ok(!Object.hasOwn(row, 'customerEmail'));
    }
    assert.ok(data.records.some(({ podName }) => podName === 'Other pod'));
    assert.ok(data.records.some(({ id, paymentMethod, participantCount }) =>
      id === bookingId(10) && paymentMethod === null && participantCount === null));
  });

  await t.test('the normal app exposes the reporting routes only to an authenticated Admin browser session', async t => {
    const { base, reporting, adminSession, cafeSession, sharedHeaders, customerToken } = await startReportingApp(t, client);
    const bearer = token => ({ Authorization: 'Bearer ' + token });
    const adminHeaders = bearer(adminSession.accessToken);
    const range = 'dateType=createdAt&from=2026-12-12&to=2026-12-12';
    const dashboardRange = 'from=2026-12-12&to=2026-12-12';
    const suffixes = ['', '/summary', `/${bookingId(1)}`, `/calendar?podId=${pod(1)}&date=2099-12-12`,
      `/export/preview?${range}`, `/export.csv?${range}`, `/dashboard?${dashboardRange}`, `/dashboard/recent?${dashboardRange}`];
    const report = (suffix, headers = {}, method = 'GET') => fetch(`${base}/admin/bookings${suffix}`, { headers, method });
    assert.ok(adminSession.sessionRef && adminSession.cookie);
    const activity = async () => (await client.query(
      'SELECT last_activity_at, idle_expires_at FROM public.staff_sessions WHERE id = $1', [adminSession.sessionRef],
    )).rows[0];
    const beforeReports = await activity();
    assert.ok(beforeReports);

    for (const headers of [{}, { Cookie: adminSession.cookie }, bearer(customerToken), bearer(cafeSession.accessToken)]) {
      for (const suffix of suffixes) {
        const response = await report(suffix, headers);
        assert.equal(response.status, 401, suffix);
        assert.equal(response.headers.get('cache-control'), 'no-store');
        const body = await response.json();
        assert.equal(body.success, false);
        assert.ok(['STAFF_AUTH_INVALID', 'STAFF_AUTH_REQUIRED'].includes(body.data.code));
      }
    }
    assert.equal(reporting.queries, 0);

    const successfulJson = async suffix => {
      const response = await report(suffix, adminHeaders);
      assert.equal(response.status, 200, suffix);
      assert.equal(response.headers.get('cache-control'), 'no-store');
      const envelope = await response.json();
      assert.deepEqual(Object.keys(envelope).sort(), ['data', 'message', 'success']);
      assert.equal(envelope.success, true);
      assert.equal(typeof envelope.message, 'string');
      return envelope.data;
    };
    const compareSnapshot = (actual, expected) => {
      const { asOf, ...data } = actual;
      const { asOf: expectedAsOf, ...expectedData } = expected;
      assert.ok(Number.isFinite(Date.parse(asOf)));
      assert.ok(Number.isFinite(Date.parse(expectedAsOf)));
      assert.deepEqual(data, expectedData);
    };
    const list = await successfulJson(suffixes[0]);
    assert.deepEqual(list, await service.listReservations({}));
    compareSnapshot(await successfulJson(suffixes[1]), await service.getSummary({}));
    const details = await successfulJson(suffixes[2]);
    compareSnapshot(details, await service.getDetails(bookingId(1)));
    assert.doesNotMatch(JSON.stringify(details), /fixture-private|gateway-\d|passcode_ciphertext/i);
    const started = performance.now();
    const dashboard = await successfulJson(suffixes[6]);
    t.diagnostic(`Dashboard HTTP round trip, seeded fixture: ${(performance.now() - started).toFixed(1)} ms`);
    const day = dashboard.series[0];
    assert.equal(day.current, 2);
    assert.equal(day.previousDay, '2026-12-11');
    assert.equal(Object.values(dashboard.statuses).reduce((sum, value) => sum + value, 0), day.current);
    const recent = await successfulJson(suffixes[7]);
    assert.deepEqual(recent.map(item => item.id), [bookingId(7), bookingId(5)]);
    assert.deepEqual(Object.keys(recent[0]).sort(), ['customerName', 'id', 'podName', 'sessionStart', 'status']);
    const filtered = await successfulJson(suffixes[7] + '&status=' + recent[0].status);
    assert.deepEqual(filtered, recent.filter(item => item.status === recent[0].status));
    const { gymDashboardQuery } = require('../src/modules/booking-reporting/repositories/gymDashboardQuery');
    const plan = await client.query('EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) ' + gymDashboardQuery, ['2026-12-12', '2026-12-12']);
    t.diagnostic(`Dashboard SQL execution, seeded fixture: ${plan.rows[0]['QUERY PLAN'][0]['Execution Time']} ms`);
    if (process.env.FITPOD_VERIFY_GYM_INTEGRATED === '1') {
      const webRoot = path.resolve(__dirname, '../../web-app');
      const { stdout } = await exec(process.execPath, ['tests/adminSession.browser.mjs', '--gym-dashboard-integrated'], {
        cwd: webRoot, timeout: 60_000, windowsHide: true,
        env: { ...process.env, FITPOD_GYM_FIXTURE_BASE: base, FITPOD_GYM_FIXTURE_TOKEN: adminSession.accessToken },
      });
      t.diagnostic(stdout.trim());
    }
    const calendar = await successfulJson(suffixes[3]);
    assert.equal(calendar.date, '2099-12-12');
    assert.equal(calendar.pod.id, pod(1));
    assert.equal(calendar.timezone, 'Asia/Colombo');
    assert.ok(Array.isArray(calendar.days) && calendar.days.length === 1);
    const exportRange = { dateType: 'createdAt', from: '2026-12-12', to: '2026-12-12' };
    compareSnapshot(await successfulJson(suffixes[4]), await service.previewExport(exportRange));
    const csvResponse = await report(suffixes[5], adminHeaders);
    const exported = await service.downloadExport(exportRange);
    assert.equal(csvResponse.status, 200);
    assert.match(csvResponse.headers.get('content-type'), /^text\/csv; charset=utf-8/i);
    assert.equal(csvResponse.headers.get('content-disposition'), `attachment; filename="${exported.filename}"`);
    assert.equal(csvResponse.headers.get('cache-control'), 'no-store');
    assert.deepEqual(Buffer.from(await csvResponse.arrayBuffer()), Buffer.from(exported.csv));
    assert.deepEqual(await activity(), beforeReports);

    for (const suffix of ['?pageSize=11', '/summary?podId=invalid', '/invalid-id', '/calendar', '/export/preview', '/export.csv',
      '/dashboard', '/dashboard?from=2026-01-01&to=2026-04-01', '/dashboard?from=2026-02-29&to=2026-03-01',
      `/dashboard/recent?${dashboardRange}&status=PAID`, `/dashboard?${dashboardRange}&includePayments=true`]) {
      const response = await report(suffix, adminHeaders);
      assert.equal(response.status, 400, suffix);
      const body = await response.json();
      assert.equal(body.message, 'Validation failed');
      assert.ok(body.errors.length);
    }
    const beforeWriteAttempts = reporting.queries;
    for (const method of ['POST', 'PATCH', 'DELETE']) {
      const response = await report(`/${bookingId(1)}`, adminHeaders, method);
      assert.equal(response.status, 404, method);
      await response.text();
    }
    assert.equal(reporting.queries, beforeWriteAttempts);
    const missingBooking = await report(`/${randomUUID()}`, adminHeaders);
    assert.equal(missingBooking.status, 404);
    assert.deepEqual(await missingBooking.json(), {
      success: false, message: 'Booking not found.', errors: null,
    });
    const missingPod = await report(`/calendar?podId=${randomUUID()}&date=2099-12-12`, adminHeaders);
    assert.equal(missingPod.status, 404);
    assert.equal((await missingPod.json()).message, 'Pod not found.');
    const empty = await report('/export.csv?dateType=createdAt&from=2031-01-01&to=2031-01-01', adminHeaders);
    assert.equal(empty.status, 422);
    assert.match((await empty.json()).message, /no bookings/i);
    reporting.fail = true;
    const failure = await report('/summary', adminHeaders);
    assert.equal(failure.status, 500);
    assert.equal(failure.headers.get('cache-control'), 'no-store');
    assert.deepEqual(await failure.json(), { success: false, message: 'Unable to retrieve the booking summary.' });
    reporting.fail = false;

    const logout = await fetch(`${base}/admin/auth/logout`, {
      method: 'POST', headers: { ...sharedHeaders, ...adminHeaders, 'X-FitPod-Session-Ref': adminSession.sessionRef },
    });
    assert.equal(logout.status, 204);
    const beforeRevokedRequest = reporting.queries;
    const denied = await report('/summary', adminHeaders);
    assert.equal(denied.status, 401);
    assert.equal((await denied.json()).data.code, 'STAFF_AUTH_INVALID');
    assert.equal(reporting.queries, beforeRevokedRequest);
  });

  await t.test('a disposable PostgreSQL export allows 10,000 rows and rejects an overflow after preview', async () => {
    const bulk = { dateType: 'createdAt', from: '2035-01-01', to: '2035-01-01' };
    const repo = createAdminBookingRepository(client);
    const insert = (start, end) => client.query(`
      INSERT INTO bookings (id, customer_id, pod_id, booking_type, created_at, start_time, end_time, status, payment_status, total_amount)
      SELECT ('ce000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid, $1, $2, 'SOLO',
        '2035-01-01T10:00:00Z', '2035-01-01T11:00:00Z', '2035-01-01T12:00:00Z', 'PENDING', 'PENDING', 100.01
      FROM generate_series($3::int, $4::int) n`, [customer(1), pod(1), start, end]);

    await insert(1, 10_000);
    const { gymDashboardQuery } = require('../src/modules/booking-reporting/repositories/gymDashboardQuery');
    const plan = await client.query('EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) ' + gymDashboardQuery, ['2034-10-04', '2035-01-01']);
    t.diagnostic(`Dashboard SQL execution, 90 days with 10,000 fixture bookings: ${plan.rows[0]['QUERY PLAN'][0]['Execution Time']} ms`);
    const largeDashboard = await service.getGymDashboard({ from: '2034-10-04', to: '2035-01-01' });
    assert.equal(largeDashboard.series.length, 90);
    assert.equal(largeDashboard.series.at(-1).current, 10_000);
    assert.deepEqual(largeDashboard.statuses, { PENDING: 10_000 });
    const acceptedPreview = await service.previewExport(bulk);
    assert.equal(acceptedPreview.matchingCount, 10_000);
    assert.equal(acceptedPreview.exportable, true);
    await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    try {
      const result = await service.downloadExport(bulk);
      const lines = result.csv.trimEnd().split('\r\n');
      assert.equal(lines.length, 10_001);
      assert.match(lines[1], /^"ce000000-0000-4000-8000-000000010000"/);
      assert.match(lines.at(-1), /^"ce000000-0000-4000-8000-000000000001"/);
    } finally {
      await client.query('ROLLBACK');
    }
    await insert(10_001, 10_001);
    const overLimit = await service.previewExport(bulk);
    assert.equal(overLimit.matchingCount, 10_001);
    assert.equal(overLimit.exportable, false);
    const bounded = await repo.getExportRecords(bulk, 10_000);
    assert.equal(Number(bounded.matching_count), 10_001);
    assert.deepEqual(bounded.records, []);
    await assert.rejects(service.downloadExport(bulk), /smaller date range/i);
  });
});
