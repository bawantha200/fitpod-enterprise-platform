'use strict';

const { randomUUID } = require('node:crypto');
const path = require('node:path');
const { connectTestDatabase, readDatabaseUrls } = require('./testDatabaseSafety');
const { readiness } = require('../src/modules/booking/repositories/bookingReadiness');

const settings = ['booking_settings', 'booking_durations', 'operating_hours',
  'cleaning_windows', 'booking_schedule_exceptions', 'booking_pricing_rules'];

const branch = 'br-dark-waterfall-aos7ndjd';
const endpoint = 'ep-damp-dawn-ao6lvqmh.c-2.ap-southeast-1.aws.neon.tech';
const liveSchemas = new Map();
const ownerSuites = {
  group_booking_test_: ['bookingConcurrency', 'groupBooking'],
  group_wallet_test_: ['groupWallet'],
  group_rounds_test_: ['twoRoundGroup', 'paidBookingCancellation'],
};

function ownerException(config, prefix) {
  const url = new URL(config.testUrl);
  const optIn = process.env.FITPOD_M026_LEGACY_OWNER_BRANCH;
  if (!optIn && url.username !== 'neondb_owner') return false;
  if (optIn !== branch || config.expectedBranchId !== branch ||
      config.testIdentity.database !== 'fitpod_db' || url.hostname !== endpoint ||
      (url.port && url.port !== '5432') || url.username !== 'neondb_owner' ||
      url.searchParams.get('sslmode') !== 'verify-full' || url.searchParams.get('channel_binding') !== 'require' ||
      [...url.searchParams.keys()].length !== 2 || process.env.NODE_ENV !== 'test' ||
      process.env.DATABASE_URL !== 'postgres://127.0.0.1:1/test' || process.env.PGOPTIONS ||
      process.env.FITPOD_LOCAL_PAUSE_JOBS !== 'true' || process.env.FITPOD_PAYHERE_REGRESSION_NEON !== '0' ||
      !ownerSuites[prefix].some(name => path.resolve(process.argv[1] || '') ===
        path.join(__dirname, name + '.integration.test.js'))) {
    throw Error('Legacy owner exception denied for this target or suite');
  }
  return true;
}

// The public legacy guard runs unmodified before any DDL. Inside the sandbox
// only the two canonical relation names in its OID comparisons move. Keep
// the public version gate, revisions, session identity and evidence checks.
function scopedQuery(sql, schema) {
  if (typeof sql !== 'string' || !sql.includes("to_regprocedure('public.booking_version_required()')")) return sql;
  return sql.replace(/to_regclass\('public\.(bookings|booking_settings)'\)/g,
    (_, table) => `'${schema}.${table}'::regclass`);
}

async function openSandbox(prefix, attach = false) {
  if (!['group_booking_test_', 'group_rounds_test_', 'group_wallet_test_'].includes(prefix)) throw Error('Invalid prefix');
  const owner = ownerException(readDatabaseUrls(), prefix);
  if (owner && attach && !liveSchemas.has(attach)) throw Error('Only a live fixture from this process may be attached');
  const { pool, identity, config } = await connectTestDatabase();
  let schema = prefix + randomUUID().replaceAll('-', '');
  let owned = false;
  let namespace;
  const verified = new WeakSet();
  async function checkout() {
    const client = await pool.connect();
    try {
      if (!verified.has(client)) {
        const proof = await client.query(`SELECT 1 FROM pg_catalog.pg_roles r
          WHERE r.rolname = session_user AND current_user = session_user
          AND current_database() = $1 AND current_setting('neon.branch_id', true) = $2
          AND NOT rolsuper AND has_database_privilege(current_database(),'CREATE')
          AND CASE WHEN $3::boolean THEN
            session_user='neondb_owner' AND current_database()='fitpod_db' AND $2='br-dark-waterfall-aos7ndjd'
          ELSE
          ($2 <> 'br-dark-waterfall-aos7ndjd' OR
               (session_user='fitpod_m026_it' AND current_database()='fitpod_db'))
          AND NOT (rolcreaterole OR rolcreatedb OR rolbypassrls OR rolreplication)
          AND NOT EXISTS (SELECT FROM pg_catalog.pg_auth_members WHERE member = r.oid)
          AND NOT has_schema_privilege('public','CREATE')
          AND NOT EXISTS (SELECT FROM pg_catalog.pg_class c WHERE c.relnamespace='public'::regnamespace
            AND c.relkind IN ('r','p','v','f') AND (has_table_privilege(c.oid,'INSERT,UPDATE,DELETE,TRUNCATE')
              OR has_any_column_privilege(c.oid,'INSERT,UPDATE'))) END`, [identity.database_name, identity.branch_id, owner]);
        if (!client.connection.stream.authorized || !client.connection.stream.getProtocol?.() ||
            client.connectionParameters.host !== config.testIdentity.endpoint || proof.rowCount !== 1) {
          throw Error('Unsafe qualification connection');
        }
        verified.add(client);
      }
      return client;
    } catch (error) { client.release(error); throw error; }
  }

  async function connect() {
    const client = await checkout();
    try {
      await client.query(`SET search_path TO ${schema}, pg_temp`);
      const result = await client.query(`SELECT oid FROM pg_catalog.pg_namespace
        WHERE nspname=$1 AND current_schema()=$1 AND nspowner=current_user::regrole
        AND pg_my_temp_schema()=0`, [schema]);
      if (result.rowCount !== 1 || result.rows[0].oid !== namespace) throw Error('Unowned or unexpected sandbox');
      return {
        // Forward the live TLS verdict to runtime guards without exposing the raw client.
        connection: { stream: { get authorized() { return client.connection.stream.authorized; } } },
        query: (sql, ...args) => client.query(scopedQuery(sql, schema), ...args),
        release: (err) => client.release(err),
      };
    } catch (error) { client.release(error); throw error; }
  }
  async function query(...args) {
    const client = await connect();
    try {
      const result = await client.query(...args);
      client.release();
      return result;
    } catch (error) { client.release(error); throw error; }
  }
  async function end() {
    try {
      if (owned) {
        liveSchemas.delete(schema);
        await query(`DROP SCHEMA ${schema} CASCADE`);
      }
    } finally { await pool.end(); }
  }

  try {
    if (ownerException(config, prefix) !== owner) throw Error('Qualification configuration changed');
    if (config.testIdentity.sslMode !== 'verify-full') throw Error('Require verify-full');
    if (new URL(config.testUrl).username === 'fitpod_m026_it' &&
        (identity.branch_id !== 'br-dark-waterfall-aos7ndjd' ||
         config.testIdentity.endpoint !== 'ep-damp-dawn-ao6lvqmh.c-2.ap-southeast-1.aws.neon.tech')) {
      throw Error('Unexpected qualification endpoint');
    }
    const client = await checkout();
    try {
      await client.query('BEGIN READ ONLY');
      await client.query('SET LOCAL search_path TO public, pg_temp');
      if (await readiness(client) !== 'legacy') throw Error('Legacy fixtures require unmigrated storage');
      // LIKE INCLUDING ALL can copy a serial default pointing at an inherited sequence.
      if (owner && prefix !== 'group_wallet_test_') {
        const templates = ['pods', 'bookings', 'booking_participants', 'booking_price_breakdowns', 'payments', 'booking_passcodes'];
        if (prefix === 'group_rounds_test_') templates.push('users', 'customer_profiles', 'wallets',
          'wallet_transactions');
        const unsafe = await client.query(`SELECT 1 FROM pg_catalog.pg_attrdef d
          JOIN pg_catalog.pg_class t ON t.oid=d.adrelid
          WHERE t.relnamespace='public'::regnamespace AND t.relname=ANY($1::name[])
          AND pg_get_expr(d.adbin,d.adrelid) ~* 'nextval[[:space:]]*[(]' LIMIT 1`, [templates]);
        if (unsafe.rowCount) throw Error('Fixture would inherit a sequence default');
      }
      await client.query('ROLLBACK');
      if (attach) {
        if (prefix !== 'group_rounds_test_') throw Error('Invalid attach');
        const result = await client.query(`SELECT nspname FROM pg_catalog.pg_namespace
          WHERE nspname ~ '^group_rounds_test_[a-f0-9]{32}$' AND nspowner=current_user::regrole
          AND ($1::text IS NULL OR nspname=$1)`, [attach === true ? null : attach]);
        if (result.rowCount !== 1) throw Error('Expected one owned sandbox');
        schema = result.rows[0].nspname;
      } else {
        await client.query(`CREATE SCHEMA ${schema}`);
      }
      const proof = await client.query('SELECT oid FROM pg_catalog.pg_namespace WHERE nspname=$1 AND nspowner=current_user::regrole', [schema]);
      if (proof.rowCount !== 1) throw Error('Schema ownership check failed');
      namespace = proof.rows[0].oid;
      if (owner && attach && namespace !== liveSchemas.get(schema)) throw Error('Sandbox identity changed');
      owned = !attach;
      if (owner && owned) liveSchemas.set(schema, namespace);
    } catch (error) { client.release(error); throw error; }
    client.release();
    if (!attach && prefix !== 'group_wallet_test_') {
      await query(settings.map(t => `CREATE TABLE ${schema}.${t} AS TABLE public.${t}`).join(';'));
    }
    return { connect, query, end, schema, identity };
  } catch (error) { await end(); throw error; }
}

async function openBookingSandbox() {
  const pool = await openSandbox('group_booking_test_');
  const { schema } = pool;
  try {
    await pool.query(`
      CREATE TABLE ${schema}.users AS SELECT id,name,user_type,account_status,deleted_at FROM public.users;
      CREATE TABLE ${schema}.customer_profiles AS SELECT id,user_id FROM public.customer_profiles;
      ALTER TABLE ${schema}.customer_profiles ADD PRIMARY KEY (id);
      CREATE TABLE ${schema}.pods (LIKE public.pods INCLUDING ALL);
      CREATE TABLE ${schema}.bookings (LIKE public.bookings INCLUDING ALL);
      CREATE TABLE ${schema}.booking_participants (LIKE public.booking_participants INCLUDING ALL);
      CREATE TABLE ${schema}.booking_price_breakdowns (LIKE public.booking_price_breakdowns INCLUDING ALL);
      CREATE TABLE ${schema}.payments (LIKE public.payments INCLUDING ALL);
      CREATE TABLE ${schema}.booking_passcodes (LIKE public.booking_passcodes INCLUDING ALL);
      ALTER TABLE ${schema}.bookings
        ADD FOREIGN KEY (pod_id) REFERENCES ${schema}.pods(id),
        ADD FOREIGN KEY (customer_id) REFERENCES ${schema}.customer_profiles(id);
      ALTER TABLE ${schema}.booking_participants
        ADD FOREIGN KEY (booking_id) REFERENCES ${schema}.bookings(id),
        ADD FOREIGN KEY (customer_id) REFERENCES ${schema}.customer_profiles(id);
      ALTER TABLE ${schema}.booking_price_breakdowns
        ADD FOREIGN KEY (booking_id) REFERENCES ${schema}.bookings(id);
      CREATE TABLE ${schema}.customer_friend_requests AS
        SELECT sender_customer_id, receiver_customer_id, status, deleted_at
          FROM public.customer_friend_requests WITH NO DATA;
    `);
    return pool;
  } catch (error) { await pool.end(); throw error; }
}

module.exports = { openSandbox, openBookingSandbox };
