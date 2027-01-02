'use strict';

const { Pool } = require('pg');
const { BoundClient } = require('./boundClient');
const { databasePoolOptions } = require('./databasePoolOptions');
const { attachPoolErrorHandler } = require('./databaseLifecycle');
const { approvedSharedDatabaseTarget, validateEndpoint, TARGETS } = require('../../config/sharedDatabaseTarget');

const login = 'fitpod_admin_setup_runtime';
const routines = [
  'fitpod_admin_setup_authorize(uuid,uuid,text,jsonb)',
  'fitpod_admin_setup_issue(uuid,uuid,uuid,jsonb,bytea)',
  'fitpod_admin_setup_delivery(uuid,text)',
  'fitpod_admin_setup_status(uuid)',
  'fitpod_admin_setup_complete(bytea,text)',
  'fitpod_admin_lifecycle_apply(uuid,uuid,uuid,jsonb,bytea)',
  'fitpod_admin_reset_delivery(uuid,text)',
  'fitpod_admin_reset_complete(bytea,text)',
  'fitpod_admin_approval_change(uuid,uuid,uuid,jsonb,bytea)',
].map(signature => 'public.' + signature);
// Optional until the separately reviewed self-password migration is applied.
// When present its owner, SECURITY DEFINER configuration and ACL are checked
// identically to every other permitted writer routine.
const selfPasswordRoutine = 'public.fitpod_admin_change_own_password(uuid,uuid,uuid,text)';

const passwordLogin = 'fitpod_admin_password_runtime';
const passwordRoutines = [
  'public.fitpod_admin_local_password_authorize(uuid,uuid,text,text)',
  'public.fitpod_admin_local_password_change(uuid,uuid,uuid,text)',
];

const rotationRoutines = [
  'public.fitpod_admin_local_password_rotation_status()',
  'public.fitpod_admin_local_password_rotate(text,text)',
];

async function verifyAdminWriter(client, branch, { role = login, required = routines, optional = [selfPasswordRoutine] } = {}) {
  if (!client.connection?.stream?.authorized) throw new Error('Administrator writer requires verified TLS');
  const { rows: [state] } = await client.query(`
    WITH expected AS (
      SELECT to_regprocedure(signature)::oid AS oid FROM unnest($3::text[]) AS t(signature)
      UNION ALL SELECT to_regprocedure(signature)::oid FROM unnest($4::text[]) AS t(signature)
        WHERE to_regprocedure(signature) IS NOT NULL
    ),
    app_routines AS (
      SELECT p.* FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
      WHERE n.nspname !~ '^pg_' AND n.nspname<>'information_schema'
    )
    SELECT current_database()='fitpod_db' AND current_setting('neon.branch_id',true)=$1
      AND current_user=session_user AND session_user=$2
      AND (SELECT count(*) FROM unnest($4::text[]) AS t(signature) WHERE to_regprocedure(signature) IS NOT NULL) IN (0,cardinality($4::text[]))
      AND r.rolcanlogin AND r.rolconnlimit=2 AND NOT (r.rolinherit OR r.rolsuper OR r.rolcreaterole OR r.rolcreatedb OR r.rolreplication OR r.rolbypassrls)
      AND NOT EXISTS (SELECT FROM pg_auth_members m WHERE m.member=r.oid OR (m.roleid=r.oid AND NOT (
        m.member='neondb_owner'::regrole AND m.grantor=10 AND m.admin_option AND NOT m.inherit_option AND NOT m.set_option)))
      AND NOT EXISTS (SELECT FROM pg_shdepend d WHERE d.refclassid='pg_authid'::regclass AND d.refobjid=r.oid AND d.deptype='o')
      AND NOT has_database_privilege(current_database(),'CREATE')
      AND has_schema_privilege('public','USAGE')
      AND NOT EXISTS (SELECT FROM pg_namespace n WHERE n.nspname !~ '^pg_' AND n.nspname<>'information_schema'
        AND has_schema_privilege(n.oid,'CREATE'))
      AND NOT EXISTS (SELECT FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
        WHERE n.nspname !~ '^pg_' AND n.nspname<>'information_schema' AND c.relkind IN ('r','p','v','m','f','S')
          AND CASE WHEN c.relkind='S' THEN has_sequence_privilege(c.oid,'USAGE,SELECT,UPDATE')
          ELSE has_table_privilege(c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN')
            OR has_any_column_privilege(c.oid,'SELECT,INSERT,UPDATE,REFERENCES') END)
      AND NOT EXISTS (SELECT FROM expected e LEFT JOIN app_routines p ON p.oid=e.oid WHERE
        p.oid IS NULL OR p.proowner<>'neondb_owner'::regrole OR NOT p.prosecdef
        OR p.proconfig IS DISTINCT FROM ARRAY['search_path=pg_catalog, pg_temp']
        OR NOT has_function_privilege(p.oid,'EXECUTE') OR has_function_privilege(p.oid,'EXECUTE WITH GRANT OPTION')
        OR EXISTS (SELECT FROM aclexplode(p.proacl) a WHERE a.grantee NOT IN (p.proowner,r.oid)))
      AND NOT EXISTS (SELECT FROM app_routines p WHERE NOT EXISTS (SELECT FROM expected e WHERE e.oid=p.oid)
        AND ((p.prosecdef AND p.prorettype<>'trigger'::regtype AND has_function_privilege(p.oid,'EXECUTE'))
          OR EXISTS (SELECT FROM aclexplode(p.proacl) a WHERE a.grantee=r.oid)))
      AS safe FROM pg_roles r WHERE r.rolname=session_user`, [branch, role, required, optional]);
  if (state?.safe !== true) throw new Error('Administrator writer identity or privileges are unsafe');
}

function createAdminWriterPool(env = process.env, makePool = options => new Pool(options)) {
  const value = env.FITPOD_ADMIN_SETUP_DATABASE_URL;
  if (!value) return null;
  const target = approvedSharedDatabaseTarget(env);
  const productionEnabled = env.FITPOD_ADMIN_SETUP_PRODUCTION_ENABLED === 'true';
  if ((target === TARGETS.production && (!productionEnabled || env.NODE_ENV !== 'production'))
    || env.NODE_TLS_REJECT_UNAUTHORIZED === '0') {
    throw new Error('Administrator writer requires an explicitly enabled approved target and verified TLS');
  }
  try {
    validateEndpoint(value, login, target);
  } catch {
    throw new Error('FITPOD_ADMIN_SETUP_DATABASE_URL must use the restricted Administrator qualification login');
  }
  try {
    validateEndpoint(env.DATABASE_URL, 'fitpod_shared_runtime', target);
  } catch {
    throw new Error('Administrator writer requires the shared read pool on the same qualification endpoint');
  }
  const pool = makePool({
    ...databasePoolOptions(value), Client: BoundClient, enableChannelBinding: true, max: 2,
    idleTimeoutMillis: 10_000, statement_timeout: 6000, application_name: login,
    onConnect: client => verifyAdminWriter(client, target.branch),
  });
  attachPoolErrorHandler(pool, 'Restricted Administrator writer');
  return pool;
}

// Separate, purpose-limited local-only writer. The administrator setup writer
// remains disabled in development and its existing production gate is intact.
function createLocalAdminPasswordWriterPool(env = process.env, argv = process.argv, makePool = options => new Pool(options)) {
  const value = env.FITPOD_ADMIN_PASSWORD_DATABASE_URL;
  if (!value) return null;
  // Do not activate this credential in hosting, test, or LAN profiles.
  if (env.NODE_ENV !== 'development' || !argv.includes('--local-development')
    || argv.includes('--fitpod-lan') || argv.includes('--fitpod-simple-lan')) return null;
  const target = approvedSharedDatabaseTarget(env);
  if (target !== TARGETS.production) return null;
  if (env.FITPOD_LOCAL_ADMIN === 'false'
    || env.ADMIN_SESSION_ORIGIN !== 'https://localhost:5173'
    || env.NODE_TLS_REJECT_UNAUTHORIZED === '0' || env.FITPOD_ADMIN_SETUP_DATABASE_URL) {
    throw new Error('Local Admin password writer requires secure loopback development and no setup writer');
  }
  validateEndpoint(value, passwordLogin, target);
  validateEndpoint(env.DATABASE_URL, 'fitpod_shared_runtime', target);
  const pool = makePool({
    ...databasePoolOptions(value), Client: BoundClient, enableChannelBinding: true, max: 2,
    idleTimeoutMillis: 10_000, statement_timeout: 6000, application_name: passwordLogin,
    onConnect: client => verifyAdminWriter(client, target.branch, { role: passwordLogin, required: passwordRoutines, optional: rotationRoutines }),
  });
  attachPoolErrorHandler(pool, 'Restricted local Administrator password writer');
  return pool;
}

module.exports = { createAdminWriterPool, verifyAdminWriter, createLocalAdminPasswordWriterPool };
