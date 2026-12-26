// Local HTTPS entry point for the normal Express application on the isolated Neon branch.
const { createServer } = require('node:https');
const { readFileSync } = require('node:fs');
const { randomBytes } = require('node:crypto');
const { join } = require('node:path');
const { once } = require('node:events');
const { readTestDatabase, verifyTestDatabase } = require('./android-dev-test-database.cjs');

async function start() {
  require('dotenv').config({ path: join(__dirname, '../.env'), quiet: true });
  const env = process.env;
  const target = readTestDatabase(env);
  if (target.database !== 'fitpod_db' || target.endpoint !== 'ep-broad-math-aopbqy5h' ||
      target.expectedBranch !== 'br-empty-thunder-aomginpm' || env.NODE_ENV === 'production') {
    throw new Error('Unexpected test database');
  }
  const checks = await verifyTestDatabase(target);
  if (!checks.branchMatches || !checks.writableCompute || checks.missingColumns.length) throw new Error('Test schema unavailable');
  Object.assign(env, {
    DATABASE_URL: target.options.connectionString,
    DATABASE_NEON_BRANCH_ID: target.expectedBranch,
    JWT_SECRET: randomBytes(64).toString('hex'),
    STAFF_JWT_SIGNING_KEY: randomBytes(64).toString('hex'),
    GROUP_BOOKING_CREATION_ENABLED: 'false',
    GROUP_BOOKING_SETTLEMENT_ENABLED: 'false',
    PAID_BOOKING_CANCELLATION_ENABLED: 'false',
  });
  // The shared Staff pool is pinned to production. Never mount it in this test process.
  delete env.FITPOD_SHARED_STAFF_DATABASE_URL;
  require('../src/config/localStaffDevelopment').configureLocalStaffDevelopment({ enabled: false });
  const pool = require('../src/shared/db/db');
  pool.options.connectionTimeoutMillis = 15000;
  pool.options.idleTimeoutMillis = 120000;
  pool.options.onConnect = async client => {
    const { rows: [targetInfo] } = await client.query(`
      SELECT current_setting('neon.branch_id') AS branch,
             to_regclass('public.cafe_categories') IS NULL AS legacy_menu`);
    if (targetInfo.branch !== target.expectedBranch) throw new Error('Unexpected pooled branch');
    // The test snapshot predates normalized menu categories. Project the legacy items
    // for this connection only. No persistent DDL, seed data or production fallback.
    if (targetInfo.legacy_menu) await client.query(`
      CREATE TEMP VIEW cafe_categories AS
        SELECT md5(category::text)::uuid AS id, category::text AS name, NULL::text AS description,
               true AS is_active, 0 AS sort_order, min(created_at) AS created_at, max(updated_at) AS updated_at
        FROM public.cafe_items WHERE category IS NOT NULL AND deleted_at IS NULL GROUP BY category;
      CREATE TEMP VIEW cafe_items AS
        SELECT i.id, md5(i.category::text)::uuid AS category_id, i.category, i.name,
               i.description, i.selling_price, NULL::text AS image_url, i.is_available,
               i.deleted_at, i.created_at, i.updated_at FROM public.cafe_items i`);
  };
  const { rows: [identity] } = await pool.query("SELECT current_setting('neon.branch_id') AS branch, current_database() AS db");
  if (identity.branch !== target.expectedBranch || identity.db !== target.database) throw new Error('Runtime branch mismatch');
  // Optional per-user secrets outside the repository. Only this pinned process reads them.
  const recoveryPath = join(env.LOCALAPPDATA, 'FitPod', 'recovery-test.env');
  try {
    const settings = require('dotenv').parse(readFileSync(recoveryPath));
    for (const key of ['BREVO_API_KEY', 'FITPOD_EMAIL_PROVIDER', 'FITPOD_RESET_FROM_NAME', 'FITPOD_RESET_FROM', 'FITPOD_RESET_ORIGIN',
      'FITPOD_RESET_TEST_RECIPIENT', 'FITPOD_PASSWORD_RECOVERY']) {
      env[key] = settings[key] || '';
    }
  } catch (error) {
    if (error.code !== 'ENOENT') env.FITPOD_PASSWORD_RECOVERY = 'false';
  }
  // Local test delivery is restricted to one explicitly approved mailbox.
  if (env.FITPOD_PASSWORD_RECOVERY === 'true') {
    const { delivery, mailbox, checkRecoverySchema } = require('../src/modules/customer-identity/services/passwordRecovery');
    try {
      if (env.FITPOD_RESET_ORIGIN !== 'https://localhost:5173' || !delivery(env) ||
          !mailbox.test(env.FITPOD_RESET_TEST_RECIPIENT)) throw new Error('Missing recovery settings');
      await checkRecoverySchema(pool);
    } catch {
      env.FITPOD_PASSWORD_RECOVERY = 'false';
      console.warn('Customer recovery disabled. Check test sender, recipient, origin and schema.');
    }
  }
  const app = require('../src/app');
  const booking = require('../src/modules/booking');
  app.locals.customerAuthOnly = true;
  if (env.DIRECT_SOCIAL_AUTH_ENABLED === 'true' && /^[\w-]+\.apps\.googleusercontent\.com$/.test(env.GOOGLE_WEB_CLIENT_ID || '')) {
    const { createPasswordEstablishment } = require('../src/modules/customer-identity/services/passwordEstablishment');
    app.locals.passwordEstablishment = createPasswordEstablishment(pool, env.GOOGLE_WEB_CLIENT_ID);
  }
  if (env.FITPOD_PASSWORD_RECOVERY === 'true') {
    app.locals.recoveryTestMailbox = env.FITPOD_RESET_TEST_RECIPIENT.toLowerCase();
  }
  app.locals.groupBooking = await booking.prepareGroupBookingRuntime(pool);
  app.locals.paidBookingCancellation = await booking.preparePaidBookingCancellationRuntime(pool);
  if (app.locals.groupBooking.executor || app.locals.paidBookingCancellation.executor) throw new Error('Unexpected executor');
  const { sendFinancialMaintenance } = require('../src/shared/http/financialMaintenance');
  const local = require('express')();
  local.use((req, res, next) => {
    res.set('X-FitPod-Test-Branch', identity.branch);
    if (req.get('Host') !== 'localhost:5173' || (req.get('Origin') && req.get('Origin') !== 'https://localhost:5173')) {
      return res.sendStatus(403);
    }
    if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
      if (req.get('Origin') !== 'https://localhost:5173') return res.sendStatus(403);
      if (!/^\/api\/(auth|friends)\//.test(req.path)) return sendFinancialMaintenance(res);
    }
    next();
  });
  // Mount all normal routes, without starting the scheduler or exposing a mobile HTTP port.
  local.use(app);
  const dir = join(env.LOCALAPPDATA, 'FitPod', 'local-https');
  const server = createServer({ cert: readFileSync(join(dir, 'localhost.pem')),
    key: readFileSync(join(dir, 'localhost-key.pem')), minVersion: 'TLSv1.2' }, local);
  await once(server.listen(5004, '127.0.0.1'), 'listening');
  console.info('Integrated customer test HTTPS 5004', identity.branch, identity.db, checks.tlsProtocol);
}

start().catch(error => {
  console.error('Integrated test startup failed', error.code || error.name);
  process.exit(1);
});
