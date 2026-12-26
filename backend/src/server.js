require("dotenv").config();

const { readFileSync } = require('node:fs');
const { createServer: createHttpServer } = require('node:http');
const { createServer: createHttpsServer } = require('node:https');
const { join } = require('node:path');
const express = require('express');
const localDevelopment = require.main === module && process.argv.includes('--local-development');
const secureDevelopment = localDevelopment && process.env.FITPOD_LOCAL_ADMIN !== 'false';
const localStaff = secureDevelopment && Boolean(process.env.FITPOD_SHARED_STAFF_DATABASE_URL);
const pauseLocalJobs = localDevelopment && (process.env.FITPOD_LOCAL_PAUSE_JOBS === 'true'
  || (localStaff && process.env.FITPOD_LOCAL_PAUSE_JOBS !== 'false'));
let localTls;
let localApiPort;

if (localDevelopment) {
  try {
    if (secureDevelopment) {
      const { configureLocalAdminDevelopment } = require('./config/localAdminDevelopment');
      configureLocalAdminDevelopment({ https: true });
      if (!process.env.DATABASE_URL?.trim()) throw new Error('DATABASE_URL is required.');
      const directory = join(process.env.LOCALAPPDATA || require('node:os').homedir(), 'FitPod', 'local-https');
      const certPath = process.env.FITPOD_LOCAL_TLS_CERT || (directory && join(directory, 'localhost.pem'));
      const keyPath = process.env.FITPOD_LOCAL_TLS_KEY || (directory && join(directory, 'localhost-key.pem'));
      if (!certPath || !keyPath) throw new Error('Configure the FitPod local HTTPS certificate and key before starting Express.');
      localTls = { cert: readFileSync(certPath), key: readFileSync(keyPath) };
      localApiPort = Number(process.env.FITPOD_LOCAL_API_TLS_PORT || 5001);
      if (!Number.isInteger(localApiPort) || localApiPort < 1024 || localApiPort > 65535
          || localApiPort === Number(process.env.PORT || 5000) || localApiPort === 5173) {
        throw new Error('Use a dedicated loopback port for FITPOD_LOCAL_API_TLS_PORT.');
      }
    }
    const { configureLocalStaffDevelopment } = require('./config/localStaffDevelopment');
    configureLocalStaffDevelopment({ enabled: localStaff, origin: process.env.ADMIN_SESSION_ORIGIN });
  } catch (error) {
    console.error(error.message);
    process.exit(1);
  }
}

const app = require("./app");
const pool = require("./shared/db/db");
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
  const groupBooking = await prepareGroupBookingRuntime(pool);
  app.locals.groupBooking = groupBooking;
  if (!groupBooking.schema.ready) console.log(`Group Booking remains disabled. Missing schema: ${groupBooking.schema.missing.join(', ')}`);
  const paidBookingCancellation = await preparePaidBookingCancellationRuntime(pool);
  app.locals.paidBookingCancellation = paidBookingCancellation;
  if (paidBookingCancellation.enabled) console.log("Paid booking cancellation enabled with FitPod Wallet refunds.");
  else console.log(`Paid booking cancellation remains disabled: ${paidBookingCancellation.reason}.`);

  let mobileApp = app;
  let webServer;
  if (localTls) {
    mobileApp = express();
    mobileApp.use(/^\/api\/(?:admin|staff|cafe\/(?:admin|auth))(?=\/|$)/i, (_req, res) => res.sendStatus(404));
    mobileApp.use(app);
    webServer = createHttpsServer(localTls, app);
  }
  const server = createHttpServer(mobileApp);
  try {
    if (webServer) await listen(webServer, localApiPort, '127.0.0.1');
    await listen(server, port, host);
  } catch (error) {
    if (webServer?.listening) webServer.close();
    throw error;
  }
  const pauseSettlement = pauseLocalJobs || financialMaintenanceEnabled();
  const reconciliation = pauseSettlement ? null : cron.schedule('* * * * *', reconcileBookings);
  let running;
  const dispatcher = !pauseSettlement && groupBooking.executor ? setInterval(() => {
    if (running || financialMaintenanceEnabled()) return;
    running = dispatchTwoRound(groupBooking.executor)
      .catch((error) => console.error('Group Booking dispatcher failed.', { code: error.code }))
      .finally(() => { running = null; });
  }, 1000) : null;
  server.once('close', () => {
    webServer?.close();
    reconciliation?.stop();
    clearInterval(dispatcher);
  });
  console.log(`FitPod Backend running on port ${server.address().port}`);
  return server;
}

if (require.main === module) {
  startServer().then(() => {
    if (secureDevelopment) console.log(`Customer mobile HTTP is retained. Secure web API is on 127.0.0.1:${localApiPort} for ${process.env.ADMIN_SESSION_ORIGIN}.`);
    if (localDevelopment) console.log(localStaff ? 'Shared Staff routes registered.' : 'Shared Staff routes disabled. Secure development and FITPOD_SHARED_STAFF_DATABASE_URL are required.');
  }).catch(async (error) => {
    console.error('Backend startup failed.', error.code || error.message);
    await pool.end();
    process.exitCode = 1;
  });
}

module.exports = { startServer };
