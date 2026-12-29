'use strict';

const { Pool } = require('pg');
const { databasePoolOptions } = require('./databasePoolOptions');
const sharedPool = require('./db');
const BoundClient = require('./boundClient');
const { attachPoolErrorHandler } = require('./databaseLifecycle');

const targetBranch = 'br-green-sunset-ao1gag58';
const targetHost = 'ep-misty-wind-aop7ebup.c-2.ap-southeast-1.aws.neon.tech';
const pools = new Map();

function validateRestrictedEndpoint(value, login) {
  const url = URL.parse(value);
  if (!url || !url.password) throw new Error('Invalid restricted development endpoint');
  if (!['postgres:', 'postgresql:'].includes(url.protocol) || url.hostname !== targetHost ||
      url.username !== login || url.pathname !== '/fitpod_db' || (url.port && url.port !== '5432') ||
      url.searchParams.get('sslmode') !== 'verify-full' ||
      url.searchParams.get('channel_binding') !== 'require' || [...url.searchParams].length !== 2) {
    throw new Error('Invalid restricted booking endpoint');
  }
}

function validateSimpleLanDatabase(env) {
  validateRestrictedEndpoint(env.DATABASE_URL, 'fitpod_shared_runtime');
  validateRestrictedEndpoint(env.FITPOD_BOOKING_DATABASE_URL, 'fitpod_booking_v4');
  validateRestrictedEndpoint(env.FITPOD_BOOKING_PUBLISHER_DATABASE_URL, 'fitpod_booking_publisher');
  if (env.DATABASE_NEON_BRANCH_ID !== targetBranch || env.FITPOD_BOOKING_PUBLICATION_BRANCH !== targetBranch) {
    throw new Error('Simple LAN requires the approved isolated development branch.');
  }
}

function restrictedPool(variable, login, max) {
  const value = process.env[variable];
  if (!value) return sharedPool;
  if (pools.has(login)) return pools.get(login);
  validateRestrictedEndpoint(value, login);
  const options = databasePoolOptions(value);
  const pool = new Pool({
    ...options, Client: BoundClient, enableChannelBinding: true, max,
    idleTimeoutMillis: 10_000, application_name: login,
  });
  attachPoolErrorHandler(pool, `Restricted ${login}`);
  pools.set(login, pool);
  return pool;
}

const getBookingPool = () => restrictedPool('FITPOD_BOOKING_DATABASE_URL', 'fitpod_booking_v4', 4);
const getPublisherPool = () => restrictedPool('FITPOD_BOOKING_PUBLISHER_DATABASE_URL', 'fitpod_booking_publisher', 1);

async function verifyBookingPoolIsolation() {
  if (!process.env.FITPOD_BOOKING_DATABASE_URL && !process.env.FITPOD_BOOKING_PUBLISHER_DATABASE_URL) return;
  const booking = getBookingPool(), publisher = getPublisherPool();
  if (booking === sharedPool || publisher === sharedPool) throw new Error('Both restricted booking connections are required');
  for (const [pool, role] of [[booking,'fitpod_booking_v4'],[publisher,'fitpod_booking_publisher']]) {
    const { rows: [session] } = await pool.query(`SELECT current_database()='fitpod_db'
      AND current_setting('neon.branch_id',true)=$1 AND session_user=$2 AND current_user=session_user
      AND NOT (rolsuper OR rolcreaterole OR rolcreatedb OR rolreplication OR rolbypassrls)
      AND NOT EXISTS (SELECT FROM pg_auth_members WHERE member=r.oid)
      AND NOT has_schema_privilege('public','CREATE') AS safe
      FROM pg_roles r WHERE rolname=session_user`, [targetBranch,role]);
    if (session?.safe !== true) throw new Error('Restricted booking session identity or grants are unsafe');
  }
  const { rows: [writer] } = await booking.query(`SELECT
    NOT has_any_column_privilege('public.bookings','INSERT')
    AND NOT has_column_privilege('public.bookings','occupied_until','UPDATE')
    AND NOT has_column_privilege('public.bookings','configuration_revision','UPDATE')
    AND NOT has_column_privilege('public.bookings','configuration_decided_at','UPDATE')
    AND NOT has_column_privilege('public.bookings','paid_cancellation_window_minutes_snapshot','UPDATE')
    AND NOT has_any_column_privilege('public.booking_configuration_revisions','INSERT,UPDATE')
    AND NOT has_table_privilege('public.booking_configuration_revisions','DELETE,TRUNCATE,TRIGGER')
    AS safe`);
  if (writer?.safe !== true) throw new Error('Booking runtime has protected write privileges');
  const { rows: [publishing] } = await publisher.query(`SELECT
    NOT has_any_column_privilege('public.bookings','INSERT,UPDATE')
    AND NOT has_table_privilege('public.bookings','DELETE,TRUNCATE,TRIGGER')
    AND NOT has_any_column_privilege('public.booking_configuration_revisions','UPDATE')
    AND NOT has_table_privilege('public.booking_configuration_revisions','DELETE,TRUNCATE,TRIGGER')
    AS safe`);
  if (publishing?.safe !== true) throw new Error('Publisher has protected write privileges');
  if (process.env.FITPOD_BOOKING_PUBLICATION_BRANCH) {
    const { rows: [gate] } = await publisher.query(`SELECT
      public.booking_version_required() IS TRUE
      AND EXISTS (SELECT 1 FROM public.booking_configuration_revisions WHERE event_type='BASELINE')
      AND EXISTS (SELECT FROM pg_trigger t JOIN pg_proc p ON p.oid=t.tgfoid
        WHERE t.tgrelid='public.booking_configuration_revisions'::regclass
          AND t.tgname='booking_publication_disabled' AND t.tgenabled='O'
          AND p.proname='m026_acceptance_publication_guard')
      AND has_column_privilege('public.booking_configuration_revisions','event_type','INSERT')
      AS ready`);
    if (gate?.ready !== true) throw new Error('Shared development publication gate is closed');
  }
  const { rows: [shared] } = await sharedPool.query(`SELECT current_database()='fitpod_db'
    AND current_setting('neon.branch_id',true)=$1
    AND NOT (r.rolsuper OR r.rolcreaterole OR r.rolcreatedb OR r.rolbypassrls)
    AND NOT EXISTS (SELECT FROM pg_roles x WHERE x.rolname IN
      ('neondb_owner','fitpod_booking_v4','fitpod_booking_publisher') AND pg_has_role(x.oid,'MEMBER'))
    AND NOT EXISTS (SELECT FROM pg_proc p WHERE p.pronamespace='public'::regnamespace
      AND p.proname='issue_booking' AND has_function_privilege(p.oid,'EXECUTE'))
    AND NOT has_any_column_privilege('public.bookings','INSERT,UPDATE')
    AND NOT has_any_column_privilege('public.booking_configuration_revisions','INSERT,UPDATE')
    AND NOT has_table_privilege('public.bookings','TRUNCATE,DELETE,TRIGGER')
    AND NOT has_table_privilege('public.booking_configuration_revisions','TRUNCATE,DELETE,TRIGGER')
    AS safe FROM pg_roles r WHERE r.rolname=session_user`,[targetBranch]);
  if (shared?.safe !== true) throw new Error('Shared runtime cannot own or write protected booking objects');
}

async function closeBookingPools() {
  await Promise.all([...pools.values()].map(pool => pool.end()));
  pools.clear();
}

// Separate login and pool. Never fall back to the shared or booking writer.
async function connectCafe() {
  if (!process.env.FITPOD_CAFE_DATABASE_URL) throw new Error('Restricted Cafe runtime unavailable');
  const client = await restrictedPool('FITPOD_CAFE_DATABASE_URL', 'fitpod_cafe_runtime', 4).connect();
  try {
    const { rows: [session] } = await client.query(`SELECT session_user='fitpod_cafe_runtime'
      AND current_user=session_user AND current_database()='fitpod_db'
      AND current_setting('neon.branch_id',true)=$1
      AND NOT (rolsuper OR rolcreaterole OR rolcreatedb OR rolreplication OR rolbypassrls)
      AND NOT EXISTS (SELECT FROM pg_auth_members WHERE member=r.oid)
      AND NOT has_schema_privilege('public','CREATE')
      AND NOT has_any_column_privilege('public.payments','INSERT,UPDATE')
      AND NOT has_any_column_privilege('public.wallets','INSERT,UPDATE')
      AND NOT has_any_column_privilege('public.wallet_transactions','INSERT,UPDATE')
      AND NOT has_table_privilege('public.payments','DELETE,TRUNCATE,TRIGGER')
      AND NOT has_table_privilege('public.wallets','DELETE,TRUNCATE,TRIGGER')
      AND NOT has_table_privilege('public.wallet_transactions','DELETE,TRUNCATE,TRIGGER')
      AS safe FROM pg_roles r WHERE rolname=session_user`, [targetBranch]);
    if (!session?.safe) throw new Error('Unsafe Cafe runtime');
    return client;
  } catch (error) { client.release(true); throw error; }
}

module.exports = { connectCafe, getBookingPool, getPublisherPool, verifyBookingPoolIsolation, closeBookingPools, validateSimpleLanDatabase };
