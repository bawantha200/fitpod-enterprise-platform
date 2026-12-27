// Point the approved sandbox tunnel only at this loopback listener.
const express = require('express');

function createIntake({ settle = false } = {}) {
  const { holdPayhereNotification } = require('../src/modules/payments/services/holdPayhereNotification');
  const { financialMaintenanceEnabled } = require('../src/shared/http/financialMaintenance');
  let notify;
  if (settle) {
    const { createPayhereNotify } = require('../src/modules/payments/controllers/walletController');
    const { processVerifiedBookingNotification } = require('../src/modules/booking');
    notify = createPayhereNotify(processVerifiedBookingNotification);
  }
  const app = express();
  app.disable('x-powered-by');
  app.post('/api/wallet/payhere/notify',
    express.urlencoded({ extended: false, limit: '32kb', inflate: false }),
    (req, res, next) => {
      if (settle && process.env.PAYHERE_SANDBOX !== 'true') return res.sendStatus(503);
      if (settle && !financialMaintenanceEnabled()) return notify(req, res, next);
      return holdPayhereNotification(req.body || {}, res, ['TOPUP', 'BOOKING']);
    });
  app.use((_err, _req, res, _next) => res.sendStatus(503));
  return app;
}

async function start() {
  const path = require('node:path');
  const fs = require('node:fs');
  require('dotenv').config({ path: path.join(__dirname, '../.env'), quiet: true });
  const env = process.env;
  const settle = process.argv[2] === '--settle';
  if (process.argv.length > 3 || (process.argv[2] && !settle)) throw new Error('Unknown intake mode');
  if (env.PAYHERE_SANDBOX !== 'true' || !env.PAYHERE_MERCHANT_ID ||
      !env.PAYHERE_MERCHANT_SECRET || !env.PAYHERE_WEB_MERCHANT_SECRET ||
      !env.PAYHERE_NOTIFY_URL) {
    throw new Error('Sandbox configuration required');
  }
  const { getConfig, requireSandboxCallback } = require('../src/modules/payments/services/payhereService');
  requireSandboxCallback(getConfig());
  if (settle) {
    if (env.NODE_ENV !== 'development' || env.FITPOD_LOCAL_SHARED_ACCEPTANCE !== 'false' ||
        env.FITPOD_LOCAL_PAUSE_JOBS !== 'true') throw new Error('Protected development profile required');
    const { validateSimpleLanDatabase, verifyBookingPoolIsolation } = require('../src/shared/db/bookingPools');
    validateSimpleLanDatabase(env);
    await verifyBookingPoolIsolation();
  }
  const dir = path.join(env.LOCALAPPDATA, 'FitPod', 'sandbox-receipts');
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  env.FITPOD_SANDBOX_RECEIPT_DB = path.join(dir, 'receipts.sqlite');
  const { DatabaseSync } = require('node:sqlite');
  const db = new DatabaseSync(env.FITPOD_SANDBOX_RECEIPT_DB);
  db.close();
  const pool = require('../src/shared/db/db');
  const { rows } = await pool.query("SELECT current_setting('neon.branch_id') AS branch, current_database() AS name");
  if (rows[0].branch !== 'br-green-sunset-ao1gag58' || rows[0].name !== 'fitpod_db') {
    throw new Error('Unexpected payment lookup target');
  }
  createIntake({ settle }).listen(5003, '127.0.0.1', error => {
    if (error) process.exit(1);
    console.log('Sandbox callback intake listening on 127.0.0.1:5003', settle ? 'verified settlement' : 'receipt storage');
  });
}

if (require.main === module) start().catch(() => {
  console.error('Sandbox callback intake failed its startup checks.');
  process.exit(1);
});
module.exports = { createIntake };
