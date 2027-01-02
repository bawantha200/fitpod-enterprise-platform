// Point the approved sandbox tunnel only at this loopback listener.
const express = require('express');
const { once } = require('node:events');
const { validateRuntimeTargets, TARGETS } = require('../src/config/sharedDatabaseTarget');
const { getConfig, requireSandboxCallback, SANDBOX_NOTIFY_PATH } = require('../src/modules/payments/services/payhereService');

const CALLBACK_HOST = '127.0.0.1';
const CALLBACK_PORT = 5003;
const FORM_TYPE = 'application/x-www-form-urlencoded';
const PROBE_HEADER = 'x-fitpod-callback-probe';

function validNotification(body) {
  const matches = (field, pattern) => typeof body?.[field] === 'string' && pattern.test(body[field]);
  return matches('merchant_id', /^[\w-]{1,64}$/) && matches('order_id', /^[\w-]{1,128}$/) &&
    matches('payhere_amount', /^\d{1,17}\.\d{2}$/) && matches('payhere_currency', /^[A-Z]{3}$/) &&
    matches('status_code', /^-?\d{1,3}$/) && matches('md5sig', /^[a-f\d]{32}$/i) &&
    (body.payment_id === undefined ? body.status_code !== '2' : matches('payment_id', /^[\w-]{1,128}$/));
}

function createIntake({ settle = false, probe } = {}) {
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
  app.use((req, res, next) => {
    res.set('Cache-Control', 'no-store');
    if (req.url !== SANDBOX_NOTIFY_PATH) return res.sendStatus(404);
    if (req.method !== 'POST') return res.set('Allow', 'POST').sendStatus(405);
    if (process.env.PAYHERE_SANDBOX !== 'true') return res.sendStatus(503);
    if (!req.is(FORM_TYPE)) return res.sendStatus(415);
    return next();
  });
  app.post(SANDBOX_NOTIFY_PATH,
    express.urlencoded({ extended: false, limit: '32kb', inflate: false }),
    (req, res, next) => {
      if (!validNotification(req.body)) {
        // The launcher sends an empty form to prove the tunnel reaches this exact listener.
        if (probe && req.get(PROBE_HEADER) === probe.request) res.set(PROBE_HEADER, probe.response);
        return res.sendStatus(400);
      }
      if (settle && !financialMaintenanceEnabled()) return notify(req, res, next);
      return holdPayhereNotification(req.body, res, ['TOPUP', 'BOOKING']);
    });
  app.use((err, _req, res, _next) => res.sendStatus([400, 413, 415].includes(err.status) ? err.status : 503));
  return app;
}

async function startIntake({ settle, probe } = {}) {
  const path = require('node:path');
  const fs = require('node:fs');
  const env = process.env;
  if (env.PAYHERE_SANDBOX !== 'true' || !env.PAYHERE_MERCHANT_ID ||
      !env.PAYHERE_MERCHANT_SECRET || !env.PAYHERE_WEB_MERCHANT_SECRET ||
      (!probe && !env.PAYHERE_NOTIFY_URL)) {
    throw Object.assign(new Error('Sandbox configuration required'), { code: 'PAYHERE_CONFIG' });
  }
  if (!probe) requireSandboxCallback(getConfig());
  const target = validateRuntimeTargets(env, { local: env.NODE_ENV === 'development' });
  if (!target.branch || target === TARGETS.releaseQualification || (target === TARGETS.qualification && !settle)) {
    throw new Error('Protected sandbox settlement requires a verified shared target.');
  }
  if (settle) {
    if (env.NODE_ENV !== 'development' || env.FITPOD_LOCAL_SHARED_ACCEPTANCE === 'true' ||
        env.FITPOD_LOCAL_PAUSE_JOBS !== 'true') throw new Error('Protected development profile required');
    const { validateSimpleLanDatabase, verifyBookingPoolIsolation } = require('../src/shared/db/bookingPools');
    validateSimpleLanDatabase(env);
    await verifyBookingPoolIsolation();
  }
  const receiptRoot = env.LOCALAPPDATA
    ? path.join(env.LOCALAPPDATA, 'FitPod', 'sandbox-receipts')
    : path.join(__dirname, '../.local-sandbox');
  const receiptFile = env.FITPOD_SANDBOX_RECEIPT_DB || path.join(receiptRoot,
    target === TARGETS.qualification ? 'qualification' : '', 'receipts.sqlite');
  fs.mkdirSync(path.dirname(receiptFile), { recursive: true, mode: 0o700 });
  env.FITPOD_SANDBOX_RECEIPT_DB = receiptFile;
  const { DatabaseSync } = require('node:sqlite');
  const db = new DatabaseSync(env.FITPOD_SANDBOX_RECEIPT_DB);
  db.close();
  const pool = require('../src/shared/db/db');
  const { rows } = await pool.query("SELECT current_setting('neon.branch_id') AS branch, current_database() AS name");
  if (rows[0].branch !== target.branch || rows[0].name !== 'fitpod_db') {
    throw new Error('Unexpected payment lookup target');
  }
  const server = createIntake({ settle, probe }).listen(CALLBACK_PORT, CALLBACK_HOST);
  await once(server, 'listening');
  console.log(`Sandbox callback listener ready on ${CALLBACK_HOST}:${CALLBACK_PORT}`);
  return server;
}

async function start() {
  const path = require('node:path');
  require('dotenv').config({ path: path.join(__dirname, '../.env'), quiet: true });
  const settle = process.argv[2] === '--settle';
  if (process.argv.length > 3 || (process.argv[2] && !settle)) throw new Error('Unknown intake mode');
  await startIntake({ settle });
}

if (require.main === module) start().catch(() => {
  console.error('Sandbox callback intake failed its startup checks.');
  process.exit(1);
});
module.exports = { CALLBACK_HOST, CALLBACK_PORT, FORM_TYPE, PROBE_HEADER, createIntake, startIntake };
