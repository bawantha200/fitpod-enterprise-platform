const fs = require('node:fs');
const path = require('node:path');
const dotenv = require('dotenv');
const { Pool } = require('pg');

const envPath = path.resolve(__dirname, '..', '.env');
const requiredColumns = {
  booking_settings: ['id', 'timezone', 'availability_interval_minutes', 'hold_duration_minutes', 'changeover_duration_minutes'],
  booking_durations: ['id', 'duration_minutes', 'display_label', 'sort_order', 'is_active'],
  operating_hours: ['weekday', 'open_time', 'close_time', 'is_active'],
  cleaning_windows: ['weekday', 'start_time', 'end_time', 'is_active'],
  booking_pricing_rules: ['id', 'rule_name', 'start_time', 'end_time', 'price_per_hour', 'is_default', 'is_active', 'applicable_days', 'created_at'],
  booking_schedule_exceptions: ['exception_date', 'is_closed', 'open_time', 'close_time'],
  bookings: ['id', 'customer_id', 'pod_id', 'start_time', 'end_time', 'hold_expires_at', 'total_amount', 'payment_status', 'status', 'deleted_at'],
  pods: ['id', 'status', 'deleted_at', 'name'],
  booking_price_breakdowns: ['booking_id', 'pricing_rule_id', 'rule_name_snapshot', 'segment_start_time', 'segment_end_time', 'duration_minutes', 'price_per_hour', 'segment_amount'],
  customer_profiles: ['id', 'user_id'],
};

const readTestEnvironment = () => {
  if (!fs.existsSync(envPath)) throw new Error('backend/.env is required for database inspection.');
  return dotenv.parse(fs.readFileSync(envPath));
};

const readDatabaseUrls = (values = readTestEnvironment()) => {
  const testUrl = values.TEST_DATABASE_URL;
  const databaseUrl = values.DATABASE_URL;
  if (!testUrl) throw new Error('TEST_DATABASE_URL is missing from backend/.env.');
  if (!databaseUrl) throw new Error('DATABASE_URL is missing from backend/.env; unable to verify database separation.');

  let testIdentity;
  let databaseIdentity;
  try {
    testIdentity = getIdentity(testUrl);
    databaseIdentity = getIdentity(databaseUrl);
  } catch (error) {
    throw new Error('A database URL in backend/.env is invalid.');
  }

  if (testIdentity.endpoint === databaseIdentity.endpoint) {
    throw new Error('TEST_DATABASE_URL uses the DATABASE_URL endpoint; test branch isolation cannot be confirmed.');
  }
  if (!testIdentity.host.endsWith('.neon.tech')) throw new Error('TEST_DATABASE_URL must use an isolated Neon endpoint.');
  if (!testIdentity.hasCredentials) throw new Error('TEST_DATABASE_URL must contain the isolated database role and password.');
  if (testIdentity.sslMode !== 'verify-full' && !(testIdentity.sslMode === 'require' && !testIdentity.libpqCompatibility)) {
    throw new Error('TEST_DATABASE_URL must require certificate and hostname verification. Use sslmode=verify-full.');
  }
  const expectedBranchId = values.TEST_DATABASE_NEON_BRANCH_ID;
  if (!/^br-[a-z0-9-]+$/i.test(expectedBranchId || '')) {
    throw new Error('Set TEST_DATABASE_NEON_BRANCH_ID in backend/.env to the isolated Neon branch ID.');
  }
  if (expectedBranchId === values.DATABASE_NEON_BRANCH_ID) {
    throw new Error('The configured Neon test and primary branch IDs must be different.');
  }
  // Neon uses the same endpoint ID and credentials for pooled and direct connections.
  // Fixtures depend on session state, so connect directly even if Console copied the pooled URL.
  const directUrl = new URL(testUrl);
  directUrl.hostname = testIdentity.endpoint;
  return { testUrl: directUrl.toString(), testIdentity, expectedBranchId };
};

const getIdentity = (connectionString) => {
  const url = new URL(connectionString);
  if (!['postgres:', 'postgresql:'].includes(url.protocol)) throw new Error('Invalid protocol.');
  return {
    host: url.hostname.toLowerCase(),
    endpoint: url.hostname.toLowerCase().replace(/-pooler(?=\.)/, ''),
    database: decodeURIComponent(url.pathname.slice(1).split('/')[0]),
    hasCredentials: Boolean(url.username && url.password && url.pathname.length > 1),
    sslMode: url.searchParams.get('sslmode'),
    libpqCompatibility: url.searchParams.get('uselibpqcompat') === 'true',
  };
};

const connectTestDatabase = async () => {
  const config = readDatabaseUrls();
  const pool = new Pool({
    connectionString: config.testUrl,
    enableChannelBinding: true,
    max: 5,
    connectionTimeoutMillis: 10000,
    application_name: 'fitpod-stage2-booking-it',
  });
  let client;
  try {
    client = await pool.connect();
  } catch (error) {
    await pool.end();
    const sqlState = /^[0-9A-Z]{5}$/.test(error.code || '') ? ` (SQLSTATE ${error.code})` : '';
    throw new Error(`Could not connect to the configured TEST_DATABASE_URL${sqlState}. Credentials and connection details were suppressed.`);
  }

  try {
    const tls = client.connection.stream;
    if (!tls?.authorized || !tls.getProtocol?.()) {
      throw new Error('Verified TLS is unavailable; refusing to run tests.');
    }
    await client.query('BEGIN READ ONLY');
    const identityResult = await client.query(`
      SELECT current_database() AS database_name,
             current_setting('neon.branch_id', true) AS branch_id
    `);
    const identity = identityResult.rows[0];
    if (identity.database_name !== config.testIdentity.database) {
      throw new Error('Connected database does not match TEST_DATABASE_URL; refusing to run tests.');
    }
    if (identity.branch_id !== config.expectedBranchId) {
      throw new Error('Neon branch does not match TEST_DATABASE_NEON_BRANCH_ID; refusing to run tests.');
    }

    const columns = await client.query(`
      SELECT table_name, column_name
        FROM information_schema.columns
       WHERE table_schema = 'public'
         AND table_name = ANY($1::text[])
    `, [Object.keys(requiredColumns)]);
    const available = new Map();
    for (const row of columns.rows) {
      if (!available.has(row.table_name)) available.set(row.table_name, new Set());
      available.get(row.table_name).add(row.column_name);
    }
    const missing = Object.entries(requiredColumns).flatMap(([table, required]) => {
      const found = available.get(table) || new Set();
      if (!found.size) return [`public.${table}`];
      return required.filter((column) => !found.has(column)).map((column) => `public.${table}.${column}`);
    });
    if (missing.length) {
      throw new Error(`Required test schema is missing: ${missing.join(', ')}.`);
    }

    await client.query('ROLLBACK');
    client.release();
    return { pool, config, identity, tlsProtocol: tls.getProtocol() };
  } catch (error) {
    try { await client.query('ROLLBACK'); } catch (_) { /* leave the database unchanged */ }
    client.release();
    await pool.end();
    if (error.message.startsWith('Connected database') || error.message.startsWith('Neon branch') || error.message.startsWith('Required test schema') || error.message.startsWith('Verified TLS')) {
      throw error;
    }
    throw new Error('Could not validate TEST_DATABASE_URL identity/schema. Credentials and connection details were suppressed.');
  }
};

module.exports = { readDatabaseUrls, connectTestDatabase };
