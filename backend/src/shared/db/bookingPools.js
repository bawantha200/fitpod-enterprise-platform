'use strict';

const { Pool } = require('pg');
const { databasePoolOptions } = require('./databasePoolOptions');
const sharedPool = require('./db');
const { attachPoolErrorHandler } = require('./databaseLifecycle');
const { approvedSharedDatabaseTarget, isQualificationTarget, validateEndpoint, validateRuntimeTargets } = require('../../config/sharedDatabaseTarget');
const pools = new Map();
// Qualification inherited the production-only publication trigger.
const qualificationGuardHash = 'f90a9cb091ed54e188f4b6d1a4aa4ce1f802dd9c286de517b6d706c0921f2d4e';


function validateSimpleLanDatabase(env) {
  validateRuntimeTargets(env, { local: true, requireRestricted: true });
}

function restrictedPool(variable, login, max) {
  const value = process.env[variable];
  if (!value) return sharedPool;
  const target = approvedSharedDatabaseTarget();
  validateEndpoint(value, login, target);
  if (pools.has(login)) {
    if (pools.get(login).target !== target) throw new Error('Restart before changing the database target.');
    return pools.get(login).pool;
  }
  const options = databasePoolOptions(value);
  const { BoundClient } = require('./boundClient');
  const pool = new Pool({
    ...options, Client: BoundClient, enableChannelBinding: true, max,
    idleTimeoutMillis: 10_000, application_name: login,
  });
  attachPoolErrorHandler(pool, `Restricted ${login}`);
  pools.set(login, { pool, target });
  return pool;
}

const getBookingPool = () => restrictedPool('FITPOD_BOOKING_DATABASE_URL', 'fitpod_booking_v4', 4);
const getPublisherPool = () => restrictedPool('FITPOD_BOOKING_PUBLISHER_DATABASE_URL', 'fitpod_booking_publisher', 1);

async function verifyBookingPoolIsolation() {
  const target = approvedSharedDatabaseTarget();
  const targetBranch = target.branch;
  require('../../modules/booking/config/bookingRulesPolicy').setPublicationVerified(null);
  validateRuntimeTargets(process.env, { local: true });
  if (!process.env.FITPOD_BOOKING_DATABASE_URL && !process.env.FITPOD_BOOKING_PUBLISHER_DATABASE_URL) return;
  const booking = getBookingPool(), publisher = getPublisherPool();
  if (booking === sharedPool || publisher === sharedPool) throw new Error('Both restricted booking connections are required');
  for (const [pool, role] of [[booking,'fitpod_booking_v4'],[publisher,'fitpod_booking_publisher']]) {
    const { rows: [session] } = await pool.query(`SELECT current_database()='fitpod_db'
      AND current_setting('neon.branch_id',true)=$1 AND session_user=$2 AND current_user=session_user
      AND NOT (rolsuper OR rolcreaterole OR rolcreatedb OR rolreplication OR rolbypassrls)
      AND NOT EXISTS (SELECT FROM pg_auth_members WHERE member=r.oid)
      AND NOT has_schema_privilege('public','CREATE') AS safe
      FROM pg_roles r WHERE rolname=session_user`, [targetBranch,role]).catch(error => {
      throw Object.assign(error, { runtimeRole: role });
    });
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
          AND p.pronamespace='public'::regnamespace AND p.proname='m026_acceptance_publication_guard'
          AND t.tgtype=7 AND p.prosecdef AND p.proconfig @> ARRAY['search_path=pg_catalog']
          AND p.proowner=(SELECT relowner FROM pg_class WHERE oid=t.tgrelid)
          AND ($1::text IS NULL OR encode(sha256(convert_to(btrim(replace(p.prosrc, chr(13), ''), E' \n\t'),'UTF8')),'hex')=$1)
          AND NOT EXISTS (SELECT FROM aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) WHERE grantee=0))
      AND has_column_privilege('public.booking_settings','configuration_version','UPDATE')
      AND has_column_privilege('public.booking_configuration_revisions','event_type','INSERT')
      AS ready`, [isQualificationTarget(target) ? qualificationGuardHash : null]);
    if (gate?.ready !== true) throw Object.assign(new Error('Booking publication guard verification failed'), {
      code: 'BOOKING_PUBLICATION_GUARD_MISMATCH',
      runtimeRole: 'fitpod_booking_publisher',
    });
  }
  const { rows: [shared] } = await sharedPool.query(`SELECT current_database()='fitpod_db'
    AND current_setting('neon.branch_id',true)=$1
    AND session_user='fitpod_shared_runtime' AND current_user=session_user
    AND NOT (r.rolsuper OR r.rolcreaterole OR r.rolcreatedb OR r.rolreplication OR r.rolbypassrls)
    AND NOT EXISTS (SELECT FROM pg_auth_members WHERE member=r.oid)
    AND NOT has_schema_privilege('public','CREATE')
    AND NOT EXISTS (SELECT FROM pg_roles x WHERE x.rolname IN
      ('neondb_owner','fitpod_booking_v4','fitpod_booking_publisher') AND pg_has_role(x.oid,'MEMBER'))
    AND NOT EXISTS (SELECT FROM pg_proc p WHERE p.pronamespace='public'::regnamespace
      AND p.proname='issue_booking' AND has_function_privilege(p.oid,'EXECUTE'))
    AND NOT has_any_column_privilege('public.bookings','INSERT,UPDATE')
    AND NOT has_any_column_privilege('public.booking_configuration_revisions','INSERT,UPDATE')
    AND NOT has_table_privilege('public.bookings','TRUNCATE,DELETE,TRIGGER')
    AND NOT has_table_privilege('public.booking_configuration_revisions','TRUNCATE,DELETE,TRIGGER')
    AS safe FROM pg_roles r WHERE r.rolname=session_user`,[targetBranch]).catch(error => {
    throw Object.assign(error, { runtimeRole: 'fitpod_shared_runtime' });
  });
  if (shared?.safe !== true) throw new Error('Shared runtime cannot own or write protected booking objects');
  if (isQualificationTarget(target)) {
    const client = await booking.connect();
    try {
      await client.query('BEGIN');
      const { readiness, retirementAvailable } = require('../../modules/booking/repositories/bookingReadiness');
      const { rows: [retirement] } = await client.query(`SELECT ${retirementAvailable} AS available`);
      if (retirement?.available !== true) throw new Error('Qualification historical retirement function is unavailable.');
      const { rows: [historical] } = await client.query('SELECT count(DISTINCT id)::int AS count FROM public.m026_retired_ids() AS retired(id)');
      if (historical?.count !== target.retiredBookings) throw new Error('Qualification historical retirement count is incorrect.');
      await readiness(client);
      const { rows: [issuer] } = await client.query(`SELECT p.prosecdef AND p.proconfig @> ARRAY['search_path=pg_catalog']
        AND p.proowner=(SELECT relowner FROM pg_class WHERE oid='public.bookings'::regclass)
        AND has_function_privilege(p.oid,'EXECUTE')
        AND NOT EXISTS (SELECT FROM aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) WHERE grantee=0) AS safe
        FROM pg_proc p WHERE p.oid=to_regprocedure('public.issue_booking(uuid,uuid,text,timestamptz,timestamptz,numeric,bigint,integer,integer,integer)')`);
      if (!issuer?.safe) throw new Error('Qualification issuer verification failed.');
    } finally {
      await client.query('ROLLBACK').finally(() => client.release());
    }
  }
  require('../../modules/booking/config/bookingRulesPolicy').setPublicationVerified(target);
}

async function closeBookingPools() {
  require('../../modules/booking/config/bookingRulesPolicy').setPublicationVerified(null);
  await Promise.all([...pools.values()].map(({ pool }) => pool.end()));
  pools.clear();
}

// Café uses its own verified login and never falls back to a shared pool.
async function connectCafe() {
  if (!process.env.FITPOD_CAFE_DATABASE_URL) throw new Error('Restricted Cafe runtime unavailable');
  const target = approvedSharedDatabaseTarget();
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
      AS safe FROM pg_roles r WHERE rolname=session_user`, [target.branch]);
    if (session?.safe !== true) throw new Error('Unsafe Cafe runtime');
    return client;
  } catch (error) {
    client.release(true);
    throw error;
  }
}

module.exports = { connectCafe, getBookingPool, getPublisherPool, verifyBookingPoolIsolation, closeBookingPools, validateSimpleLanDatabase, qualificationGuardHash };
