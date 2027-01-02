const test = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const express = require('express');
const { validMobileHost, createCustomerApi, createUsbCustomerApi } = require('../src/config/localCustomerApi');

test('mobile TLS accepts only explicit IPv4 loopback or an attached private address', () => {
  const addresses = ['10.2.3.4', '172.31.1.2', '192.168.1.36'];
  const interfaces = { wifi: [...addresses, '172.32.0.1', '0.0.0.0'].map(address =>
    ({ address, family: 'IPv4', internal: false })) };
  assert.equal(validMobileHost('127.0.0.1', {}), true);
  for (const address of addresses) {
    assert.equal(validMobileHost(address, interfaces), true);
    assert.equal(validMobileHost(address, {}), false);
  }
  for (const address of ['127.0.0.2', 'localhost', '::1', '0.0.0.0', '172.32.0.1']) {
    assert.equal(validMobileHost(address, interfaces), false);
  }
});

for (const profile of ['USB', 'Secure LAN', 'Simple LAN']) {
  test(`${profile} forwards only Customer requests to the app`, t => verifyRoutes(t, profile));
}

test('Simple LAN session checks cannot exhaust the sign-in limit', async t => {
  const app = require('../src/app');
  const mobile = createCustomerApi(app, { lan: true, simpleLan: true, simpleSubnet: ip => ip === '127.0.0.1' });
  const server = mobile.listen(0, '127.0.0.1');
  t.after(() => new Promise(resolve => server.close(resolve)));
  await once(server, 'listening');
  const base = `http://127.0.0.1:${server.address().port}/api/auth`;
  const staleJwt = require('jsonwebtoken').sign({ userId: 'fixture', userType: 'CUSTOMER' }, 'previous-fixture-signing-key');
  const restore = () => fetch(base + '/me', { headers: { Authorization: `Bearer ${staleJwt}` } });
  const login = () => fetch(base + '/login', { method: 'POST', body: '{}', headers: { 'Content-Type': 'application/json' } });
  for (let i = 0; i < 5; i++) assert.equal((await restore()).status, 401);
  const limited = await restore();
  assert.equal(limited.status, 429);
  assert.ok(Number(limited.headers.get('Retry-After')) > 0);
  for (let i = 0; i < 5; i++) assert.equal((await login()).status, 400);
  assert.equal((await login()).status, 429);
});

async function verifyRoutes(t, profile) {
  const lan = profile !== 'USB';
  const simpleLan = profile === 'Simple LAN';
  const target = express();
  const forwarded = [];
  target.use((req, res) => {
    assert.equal(res.locals.customerAuthOnly, true);
    assert.equal(res.locals.simpleLan, simpleLan);
    forwarded.push([req.method, req.url]);
    res.sendStatus(204);
  });
  const mobile = lan ? createCustomerApi(target, { lan, simpleLan, simpleSubnet: ip => ip === '127.0.0.1' })
    : createUsbCustomerApi(target);
  const server = mobile.listen(0, '127.0.0.1');
  t.after(() => new Promise(resolve => server.close(resolve)));
  await once(server, 'listening');
  const base = 'http://127.0.0.1:' + server.address().port;
  const allowed = {
    GET: ['auth/me', 'pods', 'banners/active', 'website-contents', 'website-contents/home',
      'chatbot/settings',
      'cafe/menu', 'cafe/categories', 'cafe/orders/my', 'cafe/orders/1',
      'wallet', 'wallet/transactions', 'wallet/topups/1', 'bookings/durations',
      'bookings/availability?date=2026-12-25', 'bookings/my', 'bookings/1', 'bookings/1/payhere-status',
      'group-bookings/capabilities', 'group-bookings/friends', 'group-bookings/invitations',
      'group-bookings/invitations/1', 'group-bookings/1', 'friends', 'friends/search', 'friends/received', 'friends/sent'],
    POST: ['auth/register', 'auth/login', 'auth/logout', 'auth/google', 'auth/google/link', 'auth/google/nonce',
      'chatbot/age-confirmation/sessions', 'chatbot/age-confirmation/sessions/1/confirm', 'chatbot/messages',
      'cafe/orders', 'cafe/orders/1/payment', 'cafe/orders/1/cancel', 'wallet/topups', 'bookings', 'bookings/1/pay-wallet', 'bookings/1/cancel',
      'bookings/1/cancel-paid', 'bookings/1/payhere', 'group-bookings', 'group-bookings/friends/eligibility',
      'group-bookings/1/invitations/respond', 'group-bookings/1/invitations/2/cancel',
      'group-bookings/1/cancel', 'friends/request/1'],
    PUT: ['friends/1/accept', 'friends/1/reject'],
    DELETE: ['chatbot/age-confirmation/sessions/1', 'friends/1/remove', 'friends/1/cancel'],
    HEAD: ['pods'],
  };
  for (const [method, paths] of Object.entries(allowed)) {
    for (const path of paths) {
      const url = '/api/' + path;
      assert.equal((await fetch(base + url, { method })).status, 204, url);
      assert.deepEqual(forwarded.pop(), [method, url]);
    }
  }
  if (lan) {
    const response = await fetch(base + '/api/health');
    assert.deepEqual(await response.json(), { success: true });
    assert.equal(response.headers.get('x-fitpod-lan-mode'), simpleLan ? 'simple' : null);
    assert.equal(response.headers.get('x-fitpod-payhere'), simpleLan ? 'unavailable' : null);
    if (simpleLan) {
      assert.equal((await fetch(base + '/api/pods', { headers: { Origin: 'https://example.invalid' } })).status, 403);
    }
    for (const path of ['bookings/%2fadmin', 'auth/%2e%2e%2fstaff', 'bookings/1%5cadmin', 'migrations', 'internal', 'diagnostics']) {
      assert.equal((await fetch(base + '/api/' + path)).status, 404);
    }
  }
  for (const path of ['admin/auth/login', 'ADMIN/roles', 'admin/staff', 'admin/permissions',
    'admin/bookings', 'admin/booking-pricing', 'admin/booking-rules', 'admin/website-contents',
    'staff/auth/me', 'staff/inventory/samples/stock', 'staff/cafe/orders', 'cafe/auth/login',
    'cafe/admin/categories', 'cafe/admin/items', 'cafe/admin/orders', 'cafe/admin/reports',
    'cafe/payhere/notify', 'wallet/payhere/notify', 'bookings/payhere/notify', 'auth/google/web', 'health', 'unknown']) {
    for (const method of ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS', 'HEAD']) {
      if (lan && path === 'health' && ['GET', 'HEAD'].includes(method)) continue;
      assert.equal((await fetch(base + '/api/' + path, { method })).status, 404, method + ' ' + path);
    }
  }
  assert.deepEqual(forwarded, []);
}
