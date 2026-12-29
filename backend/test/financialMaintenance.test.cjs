const isolation = require('./trackBIsolation.cjs');
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { once } = require('node:events');
const { test } = require('node:test');
const express = require('express');
const jwt = require('jsonwebtoken');
const { createWalletRouter } = require('../src/modules/payments/routes/walletRoutes');
const bookingRoutes = require('../src/modules/booking/routes/bookingRoutes');
const groupRoutes = require('../src/modules/booking/routes/groupBookingRoutes');
const authService = require('../src/modules/customer-identity/services/authService');
const { prepareGroupBookingRuntime } = require('../src/modules/booking/config/groupBookingRuntime');
const { preparePaidBookingCancellationRuntime } = require('../src/modules/booking/config/paidBookingCancellationRuntime');

const bookingId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const merchantSecret = 'test-merchant-secret';
const md5 = value => createHash('md5').update(value).digest('hex').toUpperCase();

function notification(order, status, amount = '500.00', currency = 'LKR') {
  const merchant = 'test-merchant';
  return {
    merchant_id: merchant, order_id: order, status_code: status, payhere_amount: amount, payhere_currency: currency,
    md5sig: md5(`${merchant}${order}${amount}${currency}${status}${md5(merchantSecret)}`),
  };
}

test('real customer routes isolate financial reads, writes and both PayHere callbacks', async t => {
  const fs = require('node:fs');
  const path = require('node:path');
  const dir = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'fitpod-receipts-'));
  delete process.env.FITPOD_SANDBOX_RECEIPT_DB;
  process.env.PAYHERE_SANDBOX = 'true';
  t.after(() => {
    delete process.env.FITPOD_SANDBOX_RECEIPT_DB;
    delete process.env.PAYHERE_SANDBOX;
    fs.rmSync(dir, { recursive: true });
  });
  process.env.FITPOD_FINANCIAL_MAINTENANCE_MODE = 'true';
  process.env.PAYHERE_MERCHANT_ID = 'test-merchant';
  process.env.PAYHERE_MERCHANT_SECRET = merchantSecret;
  t.after(() => {
    delete process.env.FITPOD_FINANCIAL_MAINTENANCE_MODE;
    delete process.env.PAYHERE_MERCHANT_ID;
    delete process.env.PAYHERE_MERCHANT_SECRET;
  });
  t.mock.method(authService, 'getMe', async authorization => {
    if (!authorization) throw Object.assign(new Error('Authentication required'), { statusCode: 401 });
    return { id: 'fixture-user', userType: 'CUSTOMER' };
  });
  const authorization = `Bearer ${jwt.sign({ userId: 'fixture-user', userType: 'CUSTOMER' }, process.env.JWT_SECRET)}`;
  isolation.setBookingRead(async sql => {
    assert.match(sql, /SELECT EXISTS.*FROM users u JOIN customer_profiles cp.*AS active/s);
    return { rows: [{ active: true }] };
  });
  t.after(() => isolation.setBookingRead(null));
  let paymentReads = 0;
  isolation.setFakePool({
    async query(sql, args) {
      if (sql.includes('FROM revoked_auth_sessions')) return { rowCount: 0, rows: [] };
      if (sql.includes('JOIN customer_profiles cp ON cp.user_id = u.id')) {
        return { rowCount: 1, rows: [{ id: 'fixture-user' }] };
      }
      if (sql.includes('SELECT amount FROM public.payments')) {
        paymentReads++;
        assert.match(sql, /merchant_order_id = \$1[\s\S]*payment_type = ANY\(\$2::text\[\]\)/);
        const type = args[0].startsWith('BK') ? 'BOOKING' : 'TOPUP';
        return { rows: args[0].endsWith('MISSING') || !args[1].includes(type) ? [] : [{ amount: '500.00' }] };
      }
      if (process.env.FITPOD_FINANCIAL_MAINTENANCE_MODE === 'false' && sql.includes('FROM wallets')) {
        return { rows: [{ balance: '75.00' }] };
      }
      assert.fail('unexpected database operation');
    },
  });
  const app = express();
  app.use('/api/wallet', createWalletRouter({ processBookingNotification: () => assert.fail('settlement invoked') }));
  app.use('/api/bookings', bookingRoutes);
  app.use('/api/group-bookings', groupRoutes);
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const { port } = server.address();
  isolation.allowPort(port);
  t.after(() => {
    isolation.revokePort(port);
    server.closeAllConnections();
    return new Promise(resolve => server.close(resolve));
  });
  const request = (path, options = {}) => fetch(`http://127.0.0.1:${port}/api${path}`, options);
  for (const [method, path] of [
    ['GET', '/wallet'], ['GET', '/wallet/transactions'], ['GET', '/wallet/topups/WT-TEST'], ['POST', '/wallet/topups'],
    ['POST', '/bookings'], ['POST', `/bookings/${bookingId}/pay-wallet`], ['POST', `/bookings/${bookingId}/payhere`],
    ['GET', `/bookings/${bookingId}/payhere-status`], ['POST', `/bookings/${bookingId}/cancel`],
    ['POST', `/bookings/${bookingId}/cancel-paid`], ['POST', '/group-bookings'],
    ['POST', '/group-bookings/friends/eligibility'], ['POST', `/group-bookings/${bookingId}/cancel`],
    ['POST', `/group-bookings/${bookingId}/invitations/respond`],
    ['POST', `/group-bookings/${bookingId}/invitations/${bookingId}/cancel`],
  ]) {
    const response = await request(path, { method, headers: { authorization } });
    assert.equal(response.status, 503, `${method} ${path}`);
    assert.equal((await response.json()).code, 'FINANCIAL_MAINTENANCE');
    assert.equal(response.headers.get('cache-control'), 'no-store');
  }
  assert.equal((await request('/wallet')).status, 401);
  assert.equal((await request('/group-bookings/capabilities', { headers: { authorization } })).status, 200);

  const notify = (path, fields) => request(`${path}/payhere/notify`, {
    method: 'POST', body: new URLSearchParams(fields),
  });
  for (const [path, order] of [['/wallet', 'WT-TEST'], ['/wallet', 'BK-TEST'], ['/bookings', 'BK-TEST']]) {
    const previousReads = paymentReads;
    assert.equal((await notify(path, { ...notification(order, '2'), md5sig: 'invalid' })).status, 400);
    assert.equal(paymentReads, previousReads);
    assert.equal((await notify(path, notification(`${order}-MISSING`, '2'))).status, 404);
    assert.equal((await notify(path, notification(order, '2', '501.00'))).status, 400);
    assert.equal((await notify(path, notification(order, '2', '500.00', 'USD'))).status, 400);
    for (const status of ['2', '2', '-2', '0', '2']) {
      const response = await notify(path, notification(order, status));
      assert.equal(response.status, 503);
      assert.equal((await response.json()).code, 'FINANCIAL_MAINTENANCE');
    }
  }
  assert.equal((await notify('/bookings', notification('WT-TEST', '2'))).status, 404);
  const file = path.join(dir, 'receipts.sqlite');
  process.env.FITPOD_SANDBOX_RECEIPT_DB = path.join(dir, 'missing', 'db');
  assert.equal((await notify('/wallet', notification('WT-TEST', '2'))).status, 503);
  process.env.FITPOD_SANDBOX_RECEIPT_DB = file;
  const listener = require('../scripts/sandbox-callback-intake.cjs').createIntake().listen(0, '127.0.0.1');
  await once(listener, 'listening');
  const intakePort = listener.address().port;
  isolation.allowPort(intakePort);
  t.after(() => {
    isolation.revokePort(intakePort);
    listener.closeAllConnections();
    listener.close();
  });
  const base = `http://127.0.0.1:${intakePort}/api`;
  for (const route of ['auth/me', 'wallet', 'admin', 'staff']) {
    assert.equal((await fetch(`${base}/${route}`)).status, 404);
  }
  for (const order of ['WT-TEST', 'BK-TEST']) {
    const body = new URLSearchParams({ ...notification(order, '2'), payment_id: '123' });
    assert.equal((await fetch(`${base}/wallet/payhere/notify`, { method: 'POST', body })).status, 200);
  }
  for (const [route, order] of [['/wallet', 'WT-TEST'], ['/bookings', 'BK-TEST']]) {
    for (const status of ['0', '2', '2', '-2']) {
      const fields = { ...notification(order, status), payment_id: '123', card_holder_name: 'discard' };
      assert.equal((await notify(route, fields)).status, 200);
    }
    assert.equal((await notify(route, notification(order, '2', '501.00'))).status, 400);
  }
  const db = new (require('node:sqlite').DatabaseSync)(file, { readOnly: true });
  const receipts = db.prepare('SELECT payload FROM sandbox_receipts').all();
  db.close();
  assert.equal(receipts.length, 6);
  assert.ok(receipts.every(row => !row.payload.includes('discard') && JSON.parse(row.payload).payment_id === '123'));
  process.env.FITPOD_FINANCIAL_MAINTENANCE_MODE = 'false';
  const normal = await request('/wallet', { headers: { authorization } });
  assert.equal(normal.status, 200);
  assert.equal((await normal.json()).data.balance, 75);
});

test('maintenance prevents startup of group settlement and paid refund executors', async () => {
  const db = { query: async sql => {
    assert.match(sql, /FROM pg_class/);
    return { rows: [] };
  } };
  const env = {
    FITPOD_FINANCIAL_MAINTENANCE_MODE: 'true', GROUP_BOOKING_CREATION_ENABLED: 'true',
    GROUP_BOOKING_SETTLEMENT_ENABLED: 'true', PAID_BOOKING_CANCELLATION_ENABLED: 'true',
  };
  const group = await prepareGroupBookingRuntime(db, env);
  assert.equal(group.creationEnabled, false);
  assert.equal(group.executor, null);
  assert.equal((await preparePaidBookingCancellationRuntime(db, env)).executor, null);
});
