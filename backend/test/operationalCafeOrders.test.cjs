const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const http = require('node:http');
const express = require('express');
const { test, before, after } = require('node:test');
const { createOperationalStaffRouter } = require('../src/modules/staff/routes/operationalStaffRoutes');
const validators = require('../src/modules/cafe/validators/cafeOrderValidators');
const validateRequest = require('../src/shared/http/validateRequest');

const ORDER_ID = 'ca11a000-0000-4000-8000-000000000001';
const permissionsByToken = new Map();
const userByToken = new Map();
const permissionsByUser = new Map();
let server;
let app;
let origin;
let calls;

function tokenFor(name, permissions = []) {
  const token = createHash('sha256').update(name).digest('base64url');
  const userId = `staff-${name}`;
  permissionsByToken.set(createHash('sha256').update(token, 'ascii').digest('hex'), userId);
  userByToken.set(token, userId);
  permissionsByUser.set(userId, permissions);
  return token;
}

const tokens = {
  read: tokenFor('reader', ['cafe.orders.read']),
  walkIn: tokenFor('walkin', ['cafe.orders.create_walk_in']),
  accept: tokenFor('accept', ['cafe.orders.accept']),
  reject: tokenFor('reject', ['cafe.orders.reject']),
  prepare: tokenFor('prepare', ['cafe.orders.prepare']),
  ready: tokenFor('ready', ['cafe.orders.mark_ready']),
  complete: tokenFor('complete', ['cafe.orders.complete']),
  wrong: tokenFor('wrong', ['cafe.orders.read']),
};

const pool = {
  async query(sql, values = []) {
    const text = String(sql);
    if (text.includes('FROM public.staff_portal_sessions s JOIN public.users u')) {
      const userId = permissionsByToken.get(Buffer.from(values[0]).toString('hex'));
      return { rows: userId ? [{ id: userId, name: 'Café Staff' }] : [], rowCount: userId ? 1 : 0 };
    }
    if (text.includes('ARRAY(') && text.includes('FROM public.users u JOIN public.staff_profiles sp')) {
      const permissions = permissionsByUser.get(values[0]);
      return { rows: permissions ? [{ permissions }] : [], rowCount: permissions ? 1 : 0 };
    }
    throw new Error('Unexpected Staff authorization query.');
  },
};

function handler(action, status = 200) {
  return (req, res) => {
    calls.push({ action, userId: req.user.id, params: req.params, query: req.query, body: req.body });
    res.status(status).json({ success: true, data: calls.at(-1) });
  };
}

function headers(token, { json = false, authorization = false } = {}) {
  return {
    host: new URL(origin).host,
    origin,
    'x-fitpod-operational-staff': 'v1',
    ...(token ? { cookie: `__Host-fitpod-operational-staff=${token}` } : {}),
    ...(json ? { 'content-type': 'application/json' } : {}),
    ...(authorization ? { authorization: 'Bearer ignored-by-cookie-contract' } : {}),
  };
}

async function request(path, { token, method = 'GET', body, authorization = false } = {}) {
  return fetch(`http://localhost:${server.address().port}${path}`, {
    method,
    headers: headers(token, { json: body !== undefined, authorization }),
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

before(async () => {
  calls = [];
  app = express();
  server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, resolve));
  origin = `http://localhost:${server.address().port}`;
  const controller = {
    listStaffOrders: handler('list'),
    getStaffOrder: handler('detail'),
    createWalkInOrder: handler('walk-in', 201),
    updateStaffStatus: handler('status'),
  };
  app.use('/api/staff', createOperationalStaffRouter({
    pool,
    origin,
    cafeOrderOperations: { controller, validators, validateRequest },
  }));
});

after(async () => {
  if (server) await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
});

test('cookie session is required and Bearer headers are rejected by the operational contract', async () => {
  assert.equal((await request('/api/staff/cafe/orders')).status, 401);
  assert.equal((await request('/api/staff/cafe/orders', { token: 'x'.repeat(43) })).status, 401);
  assert.equal((await request('/api/staff/cafe/orders', { token: tokens.read, authorization: true })).status, 403);
});

test('list and detail require cafe.orders.read and validate order identifiers', async () => {
  assert.equal((await request('/api/staff/cafe/orders', { token: tokens.read })).status, 200);
  assert.equal((await request(`/api/staff/cafe/orders/${ORDER_ID}`, { token: tokens.read })).status, 200);
  assert.equal((await request('/api/staff/cafe/orders', { token: tokens.walkIn })).status, 403);
  assert.equal((await request('/api/staff/cafe/orders/not-a-uuid', { token: tokens.read })).status, 400);
});

test('walk-in creation requires its permission and invokes the handler with the session identity', async () => {
  const denied = await request('/api/staff/cafe/orders/walk-in', {
    method: 'POST', token: tokens.read, body: { customerName: 'Walk in', items: [{ menuItemId: ORDER_ID, quantity: 1 }] },
  });
  assert.equal(denied.status, 403);
  const allowed = await request('/api/staff/cafe/orders/walk-in', {
    method: 'POST', token: tokens.walkIn, body: { customerName: 'Walk in', items: [{ menuItemId: ORDER_ID, quantity: 1 }] },
  });
  assert.equal(allowed.status, 201);
  assert.equal((await allowed.json()).data.userId, userByToken.get(tokens.walkIn));
});

test('each staff order status transition requires its matching permission', async () => {
  const actions = [
    ['accepted', tokens.accept],
    ['rejected', tokens.reject],
    ['preparing', tokens.prepare],
    ['ready', tokens.ready],
    ['completed', tokens.complete],
  ];
  for (const [status, token] of actions) {
    const allowed = await request(`/api/staff/cafe/orders/${ORDER_ID}/status`, {
      method: 'PATCH', token, body: { status },
    });
    assert.equal(allowed.status, 200, status);
    const denied = await request(`/api/staff/cafe/orders/${ORDER_ID}/status`, {
      method: 'PATCH', token: tokens.wrong, body: { status },
    });
    assert.equal(denied.status, 403, status);
  }
  const cancelled = await request(`/api/staff/cafe/orders/${ORDER_ID}/status`, {
    method: 'PATCH', token: tokens.complete, body: { status: 'cancelled' },
  });
  assert.equal(cancelled.status, 403);
});
