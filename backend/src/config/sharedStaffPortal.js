const { createHash } = require('node:crypto');
const { Pool } = require('pg');
const { databasePoolOptions } = require('../shared/db/databasePoolOptions');
const { createOperationalStaffRouter } = require('../modules/staff/index');
const { createStaffManagementRoutes } = require('../modules/staff/index');
const manifest = require('../../database/checks/shared-staff-migration-manifest.json');

const branch = 'br-green-sunset-ao1gag58';
const endpoint = '3891e7dfddd9';

function auditedRuntimeOptions(value) {
  const url = new URL(value);
  const direct = url.hostname.replace(/-pooler(?=\.)/, '');
  const hash = createHash('sha256').update(direct).digest('hex').slice(0, 12);
  if (hash !== endpoint || !direct.endsWith('.neon.tech') || url.pathname !== '/fitpod_db'
      || !url.username || url.username === 'neondb_owner') throw new Error('Staff runtime database does not match the reviewed target.');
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

function mountSharedStaffPortal(app, env = process.env, createPool = options => new Pool(options), { cafeOrderOperations } = {}) {
  if (env.FITPOD_SHARED_STAFF_API !== 'true' && env.FITPOD_SHARED_STAFF_MANAGEMENT !== 'true') return;
  const staffEnabled = env.FITPOD_SHARED_STAFF_API === 'true';
  const managementEnabled = env.FITPOD_SHARED_STAFF_MANAGEMENT === 'true';
  const authorizationEnabled = env.FITPOD_SHARED_STAFF_RBAC === 'true';
  // No route activation and no pool allocation for a partial launch configuration.
  if (!authorizationEnabled || (managementEnabled && !staffEnabled)) return;
  const staffOrigin = httpsOrigin(env.FITPOD_SHARED_STAFF_ORIGIN);
  const adminOrigin = managementEnabled ? httpsOrigin(env.FITPOD_SHARED_STAFF_ADMIN_ORIGIN) : staffOrigin;
  const pool = createPool({ ...auditedRuntimeOptions(env.FITPOD_SHARED_STAFF_DATABASE_URL), max: 5, query_timeout: 5500 });
  pool.on?.('error', () => console.warn('Staff runtime database connection unavailable.'));
  app.locals.closeSharedStaffPool = () => pool.end?.();

  const warned = new Set();
  function report(message) {
    if (warned.has(message)) return;
    warned.add(message);
    console.warn('Staff readiness: ' + message);
  }

  function gate(check) {
    return async (req, res, next) => {
      if (!req.secure) return unavailable(res);
      let db;
      try {
        db = await pool.connect();
        if (!db.connection.stream.authorized) return unavailable(res);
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
          [manifest.portal.sha256, manifest.management.sha256, manifest.catalogue.sha256, manifest.cafeOrders.sha256, manifest.cafeOrdersRollback.sha256]);
        if (!state || state.database !== 'fitpod_db' || state.branch !== branch || !state.runtime
            || state.owner_member || state.bypass || state.applied !== 3 || !state.expanded_authorization || !check(state)) {
          report('Check the three core migration hashes, target, runtime grants and activation flags.');
          return unavailable(res);
        }
        // Only an intact baseline or a verified rollback can run without the order extension.
        const ready = state.orders === 'active' && state.registered === 2 && state.usable === 2;
        if (!ready) {
          if ((state.orders !== null && state.orders !== 'rolled_back') || state.registered !== 0) {
            report('Check the Cafe order migration checksum and permission registration for drift.');
            return unavailable(res);
          }
          report('Cafe orders disabled. Verify the approved staff_cafe_order_rbac migration.');
          res.locals.cafeOrdersUnavailable = true;
        }
      } catch {
        report('Check the restricted database connection, TLS and readiness query privileges.');
        return unavailable(res);
      } finally {
        db?.release();
      }
      return next();
    };
  }

  const authorizeWrite = gate(state => env.FITPOD_SHARED_STAFF_WRITERS === 'true' && state.expanded_writers);
  const management = managementEnabled
    ? createStaffManagementRoutes({ pool, origin: adminOrigin, shared: true, authorizeWrite })
    : null;
  app.use('/api/staff', gate(state => state.staff_api), createOperationalStaffRouter({
    pool, origin: staffOrigin, shared: true, setup: management?.setup, cafeOrderOperations,
  }));
  if (management) {
    const readGate = gate(state => state.management_reads);
    app.use('/api/admin', (req, res, next) => {
      if (!/^\/(?:staff|roles|permissions)(?:\/|$)/i.test(req.path)) return next();
      return readGate(req,res,() => management.admin(req,res,next));
    });
  }
  return true;
}

module.exports = { mountSharedStaffPortal };
