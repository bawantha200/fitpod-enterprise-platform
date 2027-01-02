'use strict';

const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { mkdtemp, rmdir, unlink } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { once } = require('node:events');
const { DatabaseSync } = require('node:sqlite');
const test = require('node:test');
const { createCutoverIntake, openSpool } = require('../scripts/production-cutover-intake.cjs');

async function listen(app) {
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return { origin: 'http://127.0.0.1:' + server.address().port, close: () => new Promise(resolve => server.close(resolve)) };
}

const routes = ['/api/wallet/payhere/notify', '/api/bookings/payhere/notify', '/api/cafe/payhere/notify'];
const md5 = value => createHash('md5').update(value).digest('hex').toUpperCase();

test('signed notifications persist across process startup and retries with no application routes', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'fitpod-cutover-test-'));
  const file = join(directory, 'receipts.sqlite');
  const id = 'fixture-standalone-window';
  const original = { ...process.env };
  Object.assign(process.env, {
    PAYHERE_MERCHANT_ID: 'TEST', PAYHERE_MERCHANT_SECRET: 'fixture-mobile-secret',
    PAYHERE_WEB_MERCHANT_SECRET: 'fixture-web-secret',
  });
  const body = (order, secret, status = '2') => ({
    merchant_id: 'TEST', order_id: order, payhere_amount: '10.00', payhere_currency: 'LKR',
    status_code: status, md5sig: md5(`TEST${order}10.00LKR${status}${md5(secret)}`),
    payment_id: 'fixture-payment', card_holder_name: 'never retain this field',
  });
  const notify = (server, route, fields) => fetch(server.origin + route, {
    method: 'POST', body: new URLSearchParams(fields),
  });
  try {
    assert.throws(() => openSpool(file, id));
    openSpool(file, id, { initialize: true }).close();
    assert.throws(() => openSpool(file, 'wrong-cutover-window'), /identity/);
    const notifications = [
      body('WT-fixture', 'fixture-mobile-secret'),
      body('BW-fixture', 'fixture-web-secret'),
      body('CW-fixture', 'fixture-web-secret'),
    ];
    for (let attempt = 0; attempt < 2; attempt++) {
      const spool = openSpool(file, id);
      const server = await listen(createCutoverIntake(spool));
      try {
        for (const [i, route] of routes.entries()) {
          assert.equal((await notify(server, route, notifications[i])).status, 200);
        }
        assert.equal((await notify(server, routes[0], { ...notifications[0], payhere_amount: '11.00' })).status, 400);
        assert.equal((await notify(server, routes[0], { ...notifications[0], payment_id: '' })).status, 400);
        assert.equal((await notify(server, '/api/admin/auth/login', {})).status, 503);
        assert.equal((await fetch(server.origin + '/api/wallet')).status, 503);
      } finally {
        await server.close();
        spool.close();
      }
    }
    const db = new DatabaseSync(file, { readOnly: true });
    try {
      const rows = db.prepare('SELECT route,payload FROM callback_receipts ORDER BY id').all();
      assert.deepEqual(rows.map(row => row.route), routes);
      assert.ok(rows.every(row => !Object.hasOwn(JSON.parse(row.payload), 'card_holder_name')));
    } finally { db.close(); }
  } finally {
    process.env = original;
    await unlink(file).catch(error => { if (error.code !== 'ENOENT') throw error; });
    await rmdir(directory);
  }
});

test('storage failure returns 503 without acknowledging a callback', async () => {
  const server = await listen(createCutoverIntake({ persist() { throw new Error('disk unavailable'); }, verify: () => true }));
  try {
    const response = await fetch(server.origin + routes[0], { method: 'POST', body: new URLSearchParams({
      merchant_id: 'TEST', order_id: 'fixture', payhere_amount: '10.00', payhere_currency: 'LKR',
      status_code: '0', md5sig: 'a'.repeat(32),
    }) });
    assert.equal(response.status, 503);
    assert.equal((await fetch(server.origin + '/api/health')).status, 503);
  } finally { await server.close(); }
});
