const test = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const express = require('express');
const { validMobileHost, createUsbCustomerApi } = require('../src/config/localCustomerApi');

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

test('USB forwards Customer requests intact and rejects other requests before the app', async t => {
  const target = express();
  const forwarded = [];
  target.use((req, res) => {
    forwarded.push([req.method, req.url]);
    res.sendStatus(204);
  });
  const server = createUsbCustomerApi(target).listen(0, '127.0.0.1');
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
      'chatbot/messages',
      'cafe/orders', 'wallet/topups', 'bookings', 'bookings/1/pay-wallet', 'bookings/1/cancel',
      'bookings/1/cancel-paid', 'bookings/1/payhere', 'group-bookings', 'group-bookings/friends/eligibility',
      'group-bookings/1/invitations/respond', 'group-bookings/1/invitations/2/cancel',
      'group-bookings/1/cancel', 'friends/request/1'],
    PUT: ['friends/1/accept', 'friends/1/reject'],
    DELETE: ['friends/1/remove', 'friends/1/cancel'],
    HEAD: ['pods'],
  };
  for (const [method, paths] of Object.entries(allowed)) {
    for (const path of paths) {
      const url = '/api/' + path;
      assert.equal((await fetch(base + url, { method })).status, 204, url);
      assert.deepEqual(forwarded.pop(), [method, url]);
    }
  }
  for (const path of ['admin/auth/login', 'ADMIN/roles', 'admin/staff', 'admin/permissions',
    'admin/bookings', 'admin/booking-pricing', 'admin/booking-rules', 'admin/website-contents',
    'staff/auth/me', 'staff/inventory/samples/stock', 'staff/cafe/orders', 'cafe/auth/login',
    'cafe/admin/categories', 'cafe/admin/items', 'cafe/admin/orders', 'cafe/admin/reports',
    'wallet/payhere/notify', 'bookings/payhere/notify', 'auth/google/web', 'health', 'unknown']) {
    for (const method of ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS', 'HEAD']) {
      assert.equal((await fetch(base + '/api/' + path, { method })).status, 404, method + ' ' + path);
    }
  }
  assert.deepEqual(forwarded, []);
});
