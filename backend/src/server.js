require("dotenv").config();

const localAdmin = require.main === module && process.argv.includes('--local-development')
  && process.env.FITPOD_LOCAL_ADMIN === 'true';

if (localAdmin) {
  try {
    if (process.env.PORT && process.env.PORT !== '5000') {
      throw new Error('Local Admin development requires backend port 5000.');
    }
    if (process.env.NODE_ENV !== 'production' && process.env.STAFF_JWT_SIGNING_KEY === undefined) {
      const { readLocalAdminSigningKey } = require('./config/localAdminSigningKey');
      process.env.STAFF_JWT_SIGNING_KEY = readLocalAdminSigningKey();
    }
    const { configureLocalAdminDevelopment } = require('./config/localAdminDevelopment');
    configureLocalAdminDevelopment();
  } catch (error) {
    console.error(error.message);
    process.exit(1);
  }
}

const app = require("./app");
const pool = require("./config/db");
const { prepareGroupBookingRuntime } = require("./config/groupBookingRuntime");
const { preparePaidBookingCancellationRuntime } = require("./config/paidBookingCancellationRuntime");
const bookingService = require("./services/bookingService");
const { recoverGroupDeadlines } = require("./repositories/groupWalletWorkflowRepository");
const { dispatchTwoRound } = require("./repositories/twoRoundGroupRepository");
const cron = require("node-cron");

const PORT = process.env.PORT || 5000;

// Reconcile expired holds and complete paid bookings every minute.
async function reconcileBookings() {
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
  const groupBooking = await prepareGroupBookingRuntime(pool);
  app.locals.groupBooking = groupBooking;
  if (!groupBooking.schema.ready) console.log(`Group Booking remains disabled. Missing schema: ${groupBooking.schema.missing.join(', ')}`);
  const paidBookingCancellation = await preparePaidBookingCancellationRuntime(pool);
  app.locals.paidBookingCancellation = paidBookingCancellation;
  if (paidBookingCancellation.enabled) console.log("Paid booking cancellation enabled with FitPod Wallet refunds.");
  else console.log(`Paid booking cancellation remains disabled: ${paidBookingCancellation.reason}.`);

  const server = app.listen(port, host);
  await new Promise((resolve, reject) => {
    server.once('listening', resolve);
    server.once('error', reject);
  });
  const reconciliation = cron.schedule('* * * * *', reconcileBookings);
  let running;
  const dispatcher = groupBooking.executor ? setInterval(() => {
    if (running) return;
    running = dispatchTwoRound(groupBooking.executor)
      .catch((error) => console.error('Group Booking dispatcher failed.', { code: error.code }))
      .finally(() => { running = null; });
  }, 1000) : null;
  server.once('close', () => {
    reconciliation.stop();
    clearInterval(dispatcher);
  });
  console.log(`FitPod Backend running on port ${server.address().port}`);
  return server;
}

if (require.main === module) {
  startServer().then(() => {
    if (localAdmin) console.log('Admin browser-v1 is enabled for http://localhost:5173.');
  }).catch(async (error) => {
    console.error('Backend startup failed.', error.code || error.message);
    await pool.end();
    process.exitCode = 1;
  });
}

module.exports = { startServer };
