'use strict';

const { closeSync, openSync, statSync } = require('node:fs');
const { isAbsolute } = require('node:path');
const { once } = require('node:events');
const { DatabaseSync } = require('node:sqlite');
const express = require('express');
const { verifyNotification } = require('../src/modules/payments/services/payhereService');

const callbacks = new Set(['/api/wallet/payhere/notify', '/api/bookings/payhere/notify', '/api/cafe/payhere/notify']);
const fields = {
  merchant_id: /^[\w-]{1,64}$/,
  order_id: /^[\w-]{1,128}$/,
  payhere_amount: /^\d{1,17}\.\d{2}$/,
  payhere_currency: /^LKR$/,
  status_code: /^(?:2|0|-1|-2|-3)$/,
  md5sig: /^[a-f\d]{32}$/i,
};

function openSpool(file, id, { initialize = false } = {}) {
  if (!file || !isAbsolute(file) || !/^[a-zA-Z0-9_-]{16,96}$/.test(id ?? '')) {
    throw new Error('A dedicated absolute spool path and cutover ID are required');
  }
  if (initialize) closeSync(openSync(file, 'wx', 0o600));
  if (!statSync(file).isFile()) throw new Error('The cutover spool must be an existing regular file');
  const db = new DatabaseSync(file);
  try {
    const { journal_mode: mode } = db.prepare('PRAGMA journal_mode=DELETE').get();
    db.exec('PRAGMA synchronous=EXTRA; PRAGMA busy_timeout=2000; PRAGMA trusted_schema=OFF;');
    if (mode !== 'delete' || db.prepare('PRAGMA synchronous').get().synchronous !== 3) {
      throw new Error('Durable journal mode is unavailable');
    }
    if (initialize) {
      db.exec(`BEGIN;
        CREATE TABLE cutover_identity (id TEXT PRIMARY KEY);
        CREATE TABLE callback_receipts (
          id INTEGER PRIMARY KEY, received_utc TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
          route TEXT NOT NULL, payload TEXT NOT NULL, UNIQUE(route,payload)
        );`);
      db.prepare('INSERT INTO cutover_identity(id) VALUES (?)').run(id);
      db.exec('COMMIT');
    }
    const identity = db.prepare('SELECT id FROM cutover_identity LIMIT 2').all();
    if (identity.length !== 1 || identity[0].id !== id || db.prepare('PRAGMA quick_check').get().quick_check !== 'ok') {
      throw new Error('Cutover spool identity or integrity check failed');
    }
    const persist = db.prepare('INSERT INTO callback_receipts(route,payload) VALUES (?,?) ON CONFLICT(route,payload) DO NOTHING');
    return { persist: (route, payload) => persist.run(route, JSON.stringify(payload)), close: () => db.close() };
  } catch (error) {
    db.close();
    throw error;
  }
}

function createCutoverIntake({ persist, verify = verifyNotification }) {
  const app = express();
  app.disable('x-powered-by');
  let storageAvailable = true;
  app.use((_req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });
  app.get('/api/health', (_req, res) => res.status(storageAvailable ? 200 : 503).json({ mode: 'callback-intake' }));
  app.use((req, res, next) => {
    if (req.method !== 'POST' || !callbacks.has(req.url)) {
      return res.set('Retry-After', '60').sendStatus(503);
    }
    if (!req.is('application/x-www-form-urlencoded')) return res.sendStatus(415);
    return next();
  });
  app.use(express.urlencoded({ extended: false, limit: '16kb', parameterLimit: 64, inflate: false }));
  app.use((req, res) => {
    const { body } = req;
    if (!Object.entries(fields).every(([key, pattern]) => typeof body?.[key] === 'string' && pattern.test(body[key]))) {
      return res.sendStatus(400);
    }
    if (body.payment_id === undefined ? body.status_code === '2' :
      typeof body.payment_id !== 'string' || !/^[\w-]{1,128}$/.test(body.payment_id)) return res.sendStatus(400);
    if (!verify(body)) return res.sendStatus(400);

    const payload = Object.fromEntries(Object.keys(fields).map(key => [key, body[key]]));
    payload.md5sig = payload.md5sig.toUpperCase();
    // PayHere does not include payment_id in the signature. Retain it for provider-side reconciliation.
    if (body.payment_id !== undefined) payload.payment_id = body.payment_id;
    try {
      persist(req.url, payload);
      storageAvailable = true;
      return res.status(200).send('Received');
    } catch {
      storageAvailable = false;
      return res.set('Retry-After', '60').sendStatus(503);
    }
  });
  app.use((error, _req, res, _next) => res.sendStatus([400, 413, 415].includes(error.status) ? error.status : 503));
  return app;
}

async function start() {
  // Run with hosted secrets only. This process never loads application database credentials or routers.
  const { FITPOD_CUTOVER_RECEIPT_DB: file, FITPOD_CUTOVER_SPOOL_ID: id, PORT } = process.env;
  const flags = process.argv.slice(2);
  if (flags.length === 1 && flags[0] === '--initialize') {
    openSpool(file, id, { initialize: true }).close();
    console.log('Cutover spool initialized');
    return;
  }
  if (flags.length || process.env.NODE_ENV !== 'production' || !['true','false'].includes(process.env.PAYHERE_SANDBOX) ||
      !process.env.PAYHERE_MERCHANT_ID || !process.env.PAYHERE_MERCHANT_SECRET || !process.env.PAYHERE_WEB_MERCHANT_SECRET) {
    throw new Error('Explicit PayHere environment and credentials are required');
  }
  const port = Number(PORT);
  if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new Error('Invalid intake port');
  const spool = openSpool(file, id);
  const server = createCutoverIntake(spool).listen(port);
  await once(server, 'listening');
  const stop = () => server.close(() => spool.close());
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
  console.log('PayHere cutover intake listening');
}

if (require.main === module) start().catch(() => {
  console.error('PayHere cutover intake failed its startup checks');
  process.exitCode = 1;
});
module.exports = { openSpool, createCutoverIntake };
