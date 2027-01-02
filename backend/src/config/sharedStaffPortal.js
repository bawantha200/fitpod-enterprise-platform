const { Pool } = require('pg');
const { databasePoolOptions } = require('../shared/db/databasePoolOptions');
const { attachPoolErrorHandler } = require('../shared/db/databaseLifecycle');
const { createOperationalStaffRouter } = require('../modules/staff/index');
const { createStaffManagementRoutes } = require('../modules/staff/index');
const { approvedSharedDatabaseTarget, isQualificationTarget, validateEndpoint } = require('./sharedDatabaseTarget');
const manifest = require('../../database/checks/shared-staff-migration-manifest.json');

function auditedRuntimeOptions(value, target = approvedSharedDatabaseTarget()) {
  validateEndpoint(value, 'fitpod_staff_app', target, { staff: true });
  return databasePoolOptions(value);
}

function httpsOrigin(value) {
  const origin = new URL(value);
  if (value !== origin.origin || origin.protocol !== 'https:') throw new Error('Staff origins must use HTTPS.');
  return value;
}

function unavailable(res) {
  return res.set('Cache-Control', 'no-store').status(503).json({ message: 'Staff operations are unavailable.' });
}

const databaseErrorCategories = new Map([
  ['28P01', 'invalid-database-credentials'],
  ['28000', 'invalid-database-authorization'],
  ['3D000', 'database-missing'],
  ['42501', 'insufficient-database-privilege'],
  ['42703', 'database-column-missing'],
  ['42704', 'database-object-missing'],
  ['42P01', 'database-table-missing'],
  ['53300', 'database-connection-limit'],
  ['57014', 'database-query-cancelled'],
  ['ECONNREFUSED', 'database-connection-refused'],
  ['ECONNRESET', 'database-connection-reset'],
  ['ENOTFOUND', 'database-dns-failed'],
  ['ETIMEDOUT', 'database-connection-timed-out'],
]);

function runtimeGateFailure(state, target = approvedSharedDatabaseTarget()) {
  if (!state) return 'activation-row-missing';
  if (state.database !== 'fitpod_db') return 'database-mismatch';
  if (state.branch !== target.branch) return 'branch-mismatch';
  if (!state.runtime) return 'runtime-role-missing';
  if (state.owner_member) return 'owner-role-membership';
  if (state.bypass) return 'elevated-database-privilege';
  // The three core Staff migrations are required. Cafe orders are an optional
  // extension and are validated independently below, including its rollback.
  if (state.applied !== 3) return 'migration-ledger-mismatch';
  if (!state.expanded_authorization) return 'expanded-authorization-disabled';
}

function mountSharedStaffPortal(app, env = process.env, createPool = options => new Pool(options),
  { cafeOrderOperations, saveInventory, readSamples, readInventory } = {}) {
  if (env.FITPOD_SHARED_STAFF_API !== 'true' && env.FITPOD_SHARED_STAFF_MANAGEMENT !== 'true') return;
  const staffEnabled = env.FITPOD_SHARED_STAFF_API === 'true';
  const managementEnabled = env.FITPOD_SHARED_STAFF_MANAGEMENT === 'true';
  const authorizationEnabled = env.FITPOD_SHARED_STAFF_RBAC === 'true';
  // No route activation and no pool allocation for a partial launch configuration.
  if (!authorizationEnabled || (managementEnabled && !staffEnabled)) return;
  const staffOrigin = httpsOrigin(env.FITPOD_SHARED_STAFF_ORIGIN);
  const adminOrigin = managementEnabled ? httpsOrigin(env.FITPOD_SHARED_STAFF_ADMIN_ORIGIN) : staffOrigin;
  const target = approvedSharedDatabaseTarget(env);
  const pool = createPool({ ...auditedRuntimeOptions(env.FITPOD_SHARED_STAFF_DATABASE_URL, target),
    ...((isQualificationTarget(target) || env.NODE_ENV === 'production') && {
      Client: require('../shared/db/boundClient').BoundClient, enableChannelBinding: true,
    }),
    max: 5, query_timeout: 5500 });
  if (isQualificationTarget(target)) {
    app.locals.verifyQualificationStaff = async () => {
      const { rows: [state] } = await pool.query(`SELECT current_database() AS database,
        current_setting('neon.branch_id',true) AS branch, session_user='fitpod_staff_app'
        AND current_user=session_user AND pg_has_role('fitpod_staff_runtime','USAGE')
        AND (SELECT count(*) FROM pg_auth_members WHERE member=r.oid)=1 AS runtime,
        pg_has_role('neondb_owner','MEMBER') AS owner_member,
        (rolsuper OR rolbypassrls OR rolcreatedb OR rolcreaterole OR rolreplication) AS bypass,
        (SELECT count(*)::int FROM public.fitpod_staff_schema_history WHERE rolled_back_at IS NULL
          AND (migration_id,sha256) IN (('staff_portal_shared',$1),('staff_management_shared',$2),
          ('staff_catalogue_shared',$3))) AS applied, expanded_authorization,staff_api
        FROM pg_roles r CROSS JOIN public.fitpod_staff_activation WHERE r.rolname=session_user AND singleton`,
      [manifest.portal.sha256, manifest.management.sha256, manifest.catalogue.sha256]);
      if (runtimeGateFailure(state, target) || !state.staff_api) throw new Error('Qualification Staff gate rejected.');
    };
  }
  if (pool.on) attachPoolErrorHandler(pool, 'Staff');
  app.locals.closeSharedStaffPool = () => pool.end?.();

  function gate(name, checkFailure) {
    function reject(res, reason, error) {
      if (env.NODE_ENV === 'development') {
        const category = databaseErrorCategories.get(error?.code);
        console.warn('Shared Staff gate rejected.', { gate: name, reason, ...(category && { category }) });
      }
      return unavailable(res);
    }

    return async (req, res, next) => {
      if (!req.secure) return reject(res, 'request-https-required');
      let db;
      let errorReason = 'database-connect-failed';
      try {
        db = await pool.connect();
        if (!db.connection?.stream?.authorized) return reject(res, 'database-tls-unverified');
        errorReason = 'database-gate-query-failed';
        const { rows: [state] } = await db.query(
          "SELECT current_database() AS database,current_setting('neon.branch_id',true) AS branch,"
          + " pg_has_role(current_user,'fitpod_staff_runtime','USAGE') AS runtime,"
          + " pg_has_role(current_user, 'neondb_owner', 'MEMBER') AS owner_member,"
          + " EXISTS(SELECT FROM pg_roles WHERE rolname=current_user AND (rolsuper OR rolbypassrls)) AS bypass,"
          + " (SELECT count(*)::int FROM public.fitpod_staff_schema_history WHERE rolled_back_at IS NULL"
          + " AND (migration_id,sha256) IN (('staff_portal_shared',$1),('staff_management_shared',$2),('staff_catalogue_shared',$3))) AS applied,"
          + " (SELECT CASE WHEN sha256<>$4 THEN 'invalid' WHEN rolled_back_at IS NULL THEN 'active'"
          + " WHEN rollback_sha256=$5 THEN 'rolled_back' ELSE 'invalid' END FROM public.fitpod_staff_schema_history"
          + " WHERE migration_id='staff_cafe_order_rbac') AS orders,"
          + " (SELECT count(*)::int FROM public.permissions WHERE code IN ('cafe.orders.accept','cafe.orders.reject')) AS registered,"
          + " (SELECT count(*)::int FROM public.permissions WHERE code IN ('cafe.orders.accept','cafe.orders.reject')"
          + " AND module='cafe' AND is_active AND deactivated_at IS NULL AND is_operationally_assignable) AS usable,"
          + " staff_api,expanded_authorization,management_reads,expanded_writers FROM public.fitpod_staff_activation WHERE singleton",
          [manifest.portal.sha256, manifest.management.sha256, manifest.catalogue.sha256,
            manifest.cafeOrders.sha256, manifest.cafeOrdersRollback.sha256]);
        const failure = runtimeGateFailure(state, target) || checkFailure(state);
        if (failure) return reject(res, failure);
        const cafeOrdersReady = state.orders === 'active' && state.registered === 2 && state.usable === 2;
        if (!cafeOrdersReady) {
          if ((state.orders !== null && state.orders !== 'rolled_back') || state.registered !== 0) {
            return reject(res, 'cafe-orders-integrity-mismatch');
          }
          res.locals.cafeOrdersUnavailable = true;
        }
      } catch (error) {
        return reject(res, errorReason, error);
      } finally {
        db?.release();
      }
      return next();
    };
  }

  const authorizeWrite = gate('write', state => {
    if (env.FITPOD_SHARED_STAFF_WRITERS !== 'true') return 'writers-env-disabled';
    if (!state.expanded_writers) return 'expanded-writers-disabled';
  });
  const management = managementEnabled
    ? createStaffManagementRoutes({ pool, origin: adminOrigin, shared: true, authorizeWrite })
    : null;
  app.use('/api/staff', gate('staff-api', state => state.staff_api ? undefined : 'staff-api-disabled'), createOperationalStaffRouter({
    pool, origin: staffOrigin, shared: true, setup: management?.setup, cafeOrderOperations, saveInventory, readSamples, readInventory,
    authorizePasswordWrite: authorizeWrite,
  }));
  if (management) {
    const readGate = gate('management-read', state => state.management_reads ? undefined : 'management-reads-disabled');
    app.use('/api/admin', (req, res, next) => {
      if (!/^\/(?:staff|roles|permissions)(?:\/|$)/i.test(req.path)) return next();
      return readGate(req,res,() => management.admin(req,res,next));
    });
  }
  return true;
}

module.exports = { mountSharedStaffPortal, auditedRuntimeOptions, runtimeGateFailure };
