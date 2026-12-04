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

const readDatabaseUrls = () => {
  if (!fs.existsSync(envPath)) throw new Error('backend/.env is required for database inspection.');
  const values = dotenv.parse(fs.readFileSync(envPath));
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

  if (
    testIdentity.host === databaseIdentity.host &&
    testIdentity.port === databaseIdentity.port &&
    testIdentity.database === databaseIdentity.database
  ) {
    throw new Error('TEST_DATABASE_URL points to the same database as DATABASE_URL.');
  }
  if (testIdentity.host === databaseIdentity.host) {
    throw new Error('TEST_DATABASE_URL uses the DATABASE_URL endpoint; test branch isolation cannot be confirmed.');
  }

  return { testUrl, testIdentity, databaseIdentity };
};

const getIdentity = (connectionString) => {
  const url = new URL(connectionString);
  if (!['postgres:', 'postgresql:'].includes(url.protocol)) throw new Error('Invalid protocol.');
  return {
    host: url.hostname.toLowerCase(),
    port: url.port || '5432',
    database: decodeURIComponent(url.pathname.slice(1).split('/')[0]),
  };
};

const connectTestDatabase = async () => {
  const config = readDatabaseUrls();
  const pool = new Pool({
    connectionString: config.testUrl,
    ssl: { rejectUnauthorized: false },
    max: 5,
    connectionTimeoutMillis: 10000,
    application_name: 'fitpod-stage2-booking-it',
  });
  let client;
  try {
    client = await pool.connect();
  } catch (error) {
    await pool.end();
    throw new Error('Could not connect to the configured TEST_DATABASE_URL. Credentials and connection details were suppressed.');
  }

  try {
    await client.query('BEGIN READ ONLY');
    const identityResult = await client.query(`
      SELECT current_database() AS database_name,
             current_setting('neon.branch_id', true) AS branch_id
    `);
    const identity = identityResult.rows[0];
    if (identity.database_name !== config.testIdentity.database) {
      throw new Error('Connected database does not match TEST_DATABASE_URL; refusing to run tests.');
    }
    if (!identity.branch_id) {
      throw new Error('Neon branch identity is unavailable; refusing to run tests.');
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
    return { pool, config, identity };
  } catch (error) {
    try { await client.query('ROLLBACK'); } catch (_) { /* leave the database unchanged */ }
    client.release();
    await pool.end();
    if (error.message.startsWith('Connected database') || error.message.startsWith('Neon branch') || error.message.startsWith('Required test schema')) {
      throw error;
    }
    throw new Error('Could not validate TEST_DATABASE_URL identity/schema. Credentials and connection details were suppressed.');
  }
};

module.exports = { readDatabaseUrls, connectTestDatabase };
