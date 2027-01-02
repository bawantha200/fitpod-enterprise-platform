if (require.main === module) require("dotenv").config({ quiet: true });

const { existsSync, readFileSync } = require('node:fs');
const { createServer: createHttpServer } = require('node:http');
const { createServer: createHttpsServer } = require('node:https');
const { X509Certificate, randomBytes } = require('node:crypto');
const express = require('express');
const localDevelopment = require.main === module && process.argv.includes('--local-development');
const simpleLan = localDevelopment && process.argv.includes('--fitpod-simple-lan');
const secureLan = localDevelopment && process.argv.includes('--fitpod-lan');
const lan = simpleLan || secureLan;
const lanHost = simpleLan ? process.env.FITPOD_SIMPLE_LAN_HOST : process.env.FITPOD_LOCAL_MOBILE_TLS_HOST;
if (localDevelopment) {
  try {
    if (lan && (process.env.NODE_ENV !== 'development' || process.env.FITPOD_LOCAL_ADMIN !== 'true' ||
        process.env.FITPOD_LOCAL_SHARED_ACCEPTANCE !== 'false' || process.env.FITPOD_LOCAL_PAUSE_JOBS !== 'true' ||
        process.env.PAYHERE_SANDBOX !== 'true' || process.env.PORT !== '5105' ||
        process.env.FITPOD_LOCAL_API_TLS_PORT !== '5106' || !lanHost || lanHost === '127.0.0.1' ||
        (simpleLan && secureLan))) {
      throw new Error('LAN requires the protected local development launcher.');
    }
    if (process.env.FITPOD_LOCAL_SHARED_ACCEPTANCE === 'true') throw new Error('Use restricted development URLs from backend/.env.');
    if (process.env.PAYHERE_SANDBOX !== undefined && process.env.PAYHERE_SANDBOX !== 'true') {
      throw new Error('Local development requires PayHere sandbox mode.');
    }
  } catch (error) {
    console.error(error.message);
    process.exit(1);
  }
}
let secureDevelopment = localDevelopment && process.env.FITPOD_LOCAL_ADMIN !== 'false';
let localStaff = false;
let localTls;
let localApiPort;
let localMobileTls;
let localMobileHost;
let simpleSubnet;

if (localDevelopment) {
  try {
    if (lan) {
      const { discoverLan, readLanTls, localSubnet } = require('../../scripts/lan-development.cjs');
      const adapter = discoverLan(process.env, simpleLan);
      if (adapter.address !== lanHost) throw new Error('LAN address changed. Restart the backend.');
      localMobileHost = adapter.address;
      if (secureLan) localMobileTls = readLanTls(adapter);
      if (simpleLan) simpleSubnet = localSubnet(adapter);
    }
    if (simpleLan) {
      require('./shared/db/bookingPools').validateSimpleLanDatabase(process.env);
      // HTTP sessions belong only to this test server, even with inherited production settings.
      if (!process.env.ACCESS_PASSCODE_ENCRYPTION_KEY && process.env.JWT_SECRET) {
        process.env.ACCESS_PASSCODE_ENCRYPTION_KEY = process.env.JWT_SECRET;
      }
      process.env.JWT_SECRET = randomBytes(32).toString('hex');
      process.env.FITPOD_ANDROID_AUTH_EVIDENCE = 'false';
    }
    if (secureDevelopment) {
      const { localTlsPaths } = require('../../scripts/local-tls-paths.cjs');
      if (!process.env.DATABASE_URL?.trim()) throw new Error('DATABASE_URL is required.');
      const { cert: certPath, key: keyPath } = localTlsPaths(process.env);
      // The browser API is optional for Simple LAN and always uses loopback TLS.
      if (simpleLan && !existsSync(certPath) && !existsSync(keyPath)) {
        secureDevelopment = false;
      } else {
        require('./config/localAdminDevelopment').configureLocalAdminDevelopment({ https: true });
        if (!existsSync(certPath) || !existsSync(keyPath)) throw new Error('Set up localhost HTTPS using docs/local-development-setup.md.');
        localTls = { cert: readFileSync(certPath), key: readFileSync(keyPath) };
      }
      if (!lan && process.env.FITPOD_LOCAL_MOBILE_TLS_HOST) {
        const { validMobileHost } = require('./config/localCustomerApi');
        localMobileHost = process.env.FITPOD_LOCAL_MOBILE_TLS_HOST;
        if (!validMobileHost(localMobileHost)) {
          throw new Error('Mobile HTTPS requires 127.0.0.1 or a local private IPv4 address.');
        }
        const cert = readFileSync(process.env.FITPOD_LOCAL_MOBILE_TLS_CERT || certPath);
        const key = readFileSync(process.env.FITPOD_LOCAL_MOBILE_TLS_KEY || keyPath);
        const leaf = new X509Certificate(cert);
        if (!leaf.checkIP(localMobileHost) || Date.parse(leaf.validFrom)>Date.now() ||
            Date.parse(leaf.validTo)<=Date.now()) throw new Error('Mobile HTTPS certificate is invalid for the configured endpoint.');
        localMobileTls = { cert, key, minVersion: 'TLSv1.2' };
      }
      localApiPort = Number(process.env.FITPOD_LOCAL_API_TLS_PORT || 5001);
      if (!Number.isInteger(localApiPort) || localApiPort < 1024 || localApiPort > 65535
          || localApiPort === Number(process.env.PORT || 5000) || localApiPort === 5173) {
        throw new Error('Use a dedicated loopback port for FITPOD_LOCAL_API_TLS_PORT.');
      }
    }
    localStaff = secureDevelopment && Boolean(process.env.FITPOD_SHARED_STAFF_DATABASE_URL);
    const { configureLocalStaffDevelopment } = require('./config/localStaffDevelopment');
    configureLocalStaffDevelopment({ enabled: localStaff, origin: process.env.ADMIN_SESSION_ORIGIN });
  } catch (error) {
    console.error(error.message);
    process.exit(1);
  }
}
const pauseLocalJobs = localDevelopment && (process.env.FITPOD_LOCAL_PAUSE_JOBS === 'true'
  || (localStaff && process.env.FITPOD_LOCAL_PAUSE_JOBS !== 'false'));
let qualification = false;
let releaseQualification = false;

try {
  const { validateRuntimeTargets, isQualificationTarget, TARGETS } = require('./config/sharedDatabaseTarget');
  const target = validateRuntimeTargets(process.env, { local: localDevelopment });
  if (isQualificationTarget(target)) {
    if (simpleLan) throw new Error('Qualification requires HTTPS for LAN devices.');
    qualification = true;
    process.env.FITPOD_PASSWORD_RECOVERY = 'false';
    // Only the verified Simple LAN tunnel can supply a qualification callback.
    delete process.env.PUBLIC_BASE_URL;
    delete process.env.PAYHERE_NOTIFY_URL;
  }
  if (target === TARGETS.releaseQualification) {
    if (lan) throw new Error('Release qualification requires loopback or USB.');
    releaseQualification = true;
    require('./config/releaseQualification').protectReleaseQualification(target);
  }
} catch (error) {
  if (require.main !== module) throw error;
  console.error(error.message);
  process.exit(1);
}
const app = require("./app");
const pool = require("./shared/db/db");
const { getBookingPool, verifyBookingPoolIsolation, closeBookingPools } = require("./shared/db/bookingPools");
const { prepareGroupBookingRuntime } = require("./modules/booking/index");
const { preparePaidBookingCancellationRuntime } = require("./modules/booking/index");
const bookingService = require("./modules/booking/index");
const { recoverGroupDeadlines } = require("./modules/booking/index");
const { dispatchTwoRound } = require("./modules/booking/index");
const cron = require("node-cron");
const { financialMaintenanceEnabled } = require('./shared/http/financialMaintenance');

const PORT = process.env.PORT || 5000;

function listen(server, port, host) {
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, () => {
      server.removeListener('error', reject);
      resolve();
    });
  });
}

// Reconcile expired holds and complete paid bookings every minute.
async function reconcileBookings() {
  if (financialMaintenanceEnabled()) return;
  try {
    await recoverGroupDeadlines();
  } catch (error) {
    console.error("Group deadline recovery failed:", error.message);
  }
  try {
    const expiredCount =
      await bookingService.releaseExpiredBookingHolds();
    const completedCount = await bookingService.completeEndedBookings();

    if (expiredCount > 0) {
      console.log(`${expiredCount} expired booking hold(s) released.`);
    }
    if (completedCount > 0) {
      console.log(`${completedCount} ended booking(s) marked completed.`);
    }
  } catch (error) {
    console.error("Booking lifecycle update failed:", error.message);
  }
}

async function startServer(port = PORT, host) {
  if (localStaff && !app.locals.sharedStaffPortalMounted) {
    throw new Error('Check FITPOD_SHARED_STAFF_DATABASE_URL and the approved Staff runtime role.');
  }
  try {
    await app.locals.verifyQualificationStaff?.();
  } catch (error) {
    throw Object.assign(error, { runtimeRole: 'fitpod_staff_app' });
  }
  await verifyBookingPoolIsolation();
  const bookingPool = getBookingPool();
  const groupBooking = await prepareGroupBookingRuntime(bookingPool);
  app.locals.groupBooking = groupBooking;
  if (!groupBooking.schema.ready) console.log(`Group Booking remains disabled. Missing schema: ${groupBooking.schema.missing.join(', ')}`);
  const paidBookingCancellation = await preparePaidBookingCancellationRuntime(bookingPool);
  app.locals.paidBookingCancellation = paidBookingCancellation;
  if (paidBookingCancellation.enabled) console.log("Paid booking cancellation enabled with FitPod Wallet refunds.");
  else console.log(`Paid booking cancellation remains disabled: ${paidBookingCancellation.reason}.`);

  let mobileApp = app;
  let webServer;
  if (releaseQualification) {
    const networkSafeApp = express();
    networkSafeApp.post(/^\/api\/(wallet|bookings|cafe)\/payhere\/notify\/?$/i, (_req, res) =>
      res.status(503).json({ success: false, message: 'External PayHere callbacks are disabled in release qualification.' }));
    networkSafeApp.use(app);
    mobileApp = networkSafeApp;
  }
  const webApp = mobileApp;
  const sandbox = simpleLan ? require('../scripts/simple-lan-payhere.cjs').createSimpleLanPayhere() : null;
  if (simpleLan || localMobileTls) {
    const { createCustomerApi } = require('./config/localCustomerApi');
    mobileApp = createCustomerApi(webApp, {
      lan: localMobileHost !== '127.0.0.1', simpleLan, simpleSubnet,
      getPayhereNotifyUrl: sandbox?.getNotifyUrl, isPayhereReady: sandbox?.isReady,
    });
  } else if (localTls) {
    mobileApp = express();
    mobileApp.use(/^\/api\/(?:admin|staff|cafe\/(?:admin|auth))(?=\/|$)/i, (_req, res) => res.sendStatus(404));
    mobileApp.use(webApp);
  }
  if (localTls) webServer = createHttpsServer(localTls, webApp);
  const server = localMobileTls ? createHttpsServer(localMobileTls, mobileApp) : createHttpServer(mobileApp);
  try {
    if (webServer) await listen(webServer, localApiPort, '127.0.0.1');
    await listen(server, port, localMobileHost || (localDevelopment ? '127.0.0.1' : host));
  } catch (error) {
    if (webServer?.listening) webServer.close();
    throw error;
  }
  let reconciliationRun;
  const reconciliation = (pauseLocalJobs || qualification) ? null : cron.schedule('* * * * *', () => {
    if (reconciliationRun) return;
    reconciliationRun = reconcileBookings().finally(() => { reconciliationRun = null; });
  });
  let running;
  const dispatcher = !pauseLocalJobs && !qualification && groupBooking.executor ? setInterval(() => {
    if (running || financialMaintenanceEnabled()) return;
    running = dispatchTwoRound(groupBooking.executor)
      .catch((error) => console.error('Group Booking dispatcher failed.', { code: error.code }))
      .finally(() => { running = null; });
  }, 1000) : null;
  let stopping;
  server.shutdown = () => stopping ??= (async () => {
    reconciliation?.stop();
    clearInterval(dispatcher);
    const close = listener => !listener?.listening ? Promise.resolve() : new Promise((resolve, reject) => {
      listener.close(error => error ? reject(error) : resolve());
      listener.closeIdleConnections?.();
    });
    await Promise.all([close(server), close(webServer), sandbox?.stop(), running, reconciliationRun]);
    await Promise.all([pool.end(), closeBookingPools(), app.locals.closeSharedStaffPool?.(), app.locals.closeAdminWriterPool?.()]);
  })();
  server.once('close', () => {
    server.shutdown().catch(error => console.error('Backend shutdown failed', error.code));
  });
  console.log(`FitPod Backend ${simpleLan ? 'ready' : 'running'} on port ${server.address().port}`);
  if (simpleLan) console.log('Customer API ready on Simple LAN. Use isolated test data only. Start npm run start:lan.');
  if (secureLan) console.log('Secure LAN Customer HTTPS ready. Start npm run start:lan:secure.');
  if (sandbox) void sandbox.start();
  return server;
}

if (require.main === module) {
  startServer().then(server => {
    const shutdown = () => server.shutdown().catch(error => {
      console.error('Backend shutdown failed', error.code);
      process.exitCode = 1;
    });
    process.once('SIGINT', shutdown);
    process.once('SIGTERM', shutdown);
    if (secureDevelopment) console.log(`Customer mobile transport: ${localMobileTls ? 'HTTPS' : 'HTTP'}. Secure web API is on 127.0.0.1:${localApiPort} for ${process.env.ADMIN_SESSION_ORIGIN}.`);
    if (localDevelopment) console.log(localStaff ? 'Shared Staff routes registered.' : 'Shared Staff routes disabled. Secure development and FITPOD_SHARED_STAFF_DATABASE_URL are required.');
  }).catch(async (error) => {
    console.error('Backend startup failed.', error.runtimeRole || 'Database startup checks', error.code || (error.runtimeRole ? 'Runtime verification failed.' : 'Check the database target, privileges and runtime prerequisites.'));
    await Promise.all([pool.end(), closeBookingPools(), app.locals.closeSharedStaffPool?.(), app.locals.closeAdminWriterPool?.()]);
    process.exitCode = 1;
  });
}

module.exports = { startServer };
