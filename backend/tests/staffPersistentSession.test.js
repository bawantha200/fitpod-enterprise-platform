const assert = require('node:assert/strict');
const { randomBytes, randomUUID } = require('node:crypto');
const { once } = require('node:events');
const http = require('node:http');
const test = require('node:test');
const cors = require('cors');
const express = require('express');
const jwt = require('jsonwebtoken');
const { createAdminPersistentSessions, adminSessionCors } = require('../src/modules/staff/config/adminPersistentSessions');
const { createStaffAuthRouter } = require('../src/modules/staff/routes/staffAuthRoutes');

const origin = 'https://admin.example.test';
const key = randomBytes(32);
const tab = randomUUID();
const cookie = '__Host-fitpod-admin-refresh-' + tab + '=' + randomBytes(32).toString('base64url');
const user = randomUUID();
const identity = { id: user, user_type: 'STAFF', role: 'ADMIN' };

async function fixture(t, persistent, ordinaryCors = {}) {
  const app = express();
  app.set('trust proxy', 'loopback');
  const noOp = (req, res, next) => next();
  app.locals.adminPersistentSessions = persistent;
  app.locals.staffAuthorization = {
    signingKey: key,
    revocationRepository: { isRevoked: async () => false },
    identityRepository: { findEligibleStaff: async () => identity, findPortalIdentity: async () => identity },
  };
  app.use(cors(adminSessionCors(persistent, ordinaryCors)));
  app.use('/api', createStaffAuthRouter(noOp, noOp, persistent));
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => { server.closeAllConnections(); return new Promise(resolve => server.close(resolve)); });
  const urlFor = route => 'http://127.0.0.1:' + server.address().port + '/api/' + route;
  const request = (route, method = 'GET', headers = {}, body) => fetch(urlFor(route),
    { method, headers: { 'X-Forwarded-Proto': 'https', ...headers }, body });
  request.rawStatus = (route, method, headers) => new Promise((resolve, reject) => {
    http.request(urlFor(route), { method, headers: { 'X-Forwarded-Proto': 'https', ...headers } }, response => {
      response.resume();
      resolve(response.statusCode);
    }).on('error', reject).end();
  });
  return request;
}

function token(role = 'ADMIN', sessionId) {
  const aud = role === 'ADMIN' ? 'fitpod-admin' : 'fitpod-cafe';
  return jwt.sign({ userId: user, userType: 'STAFF', role, purpose: 'staff-access', sid: sessionId },
    key, { issuer: 'fitpod', audience: aud, expiresIn: 300, jwtid: randomUUID() });
}

test('persistent cutover is opt-in and invalid production configuration fails closed', async t => {
  const staff = { signingKey: key };
  assert.equal(createAdminPersistentSessions({}, staff, {}), undefined);
  assert.equal(createAdminPersistentSessions({}, staff, { ADMIN_PERSISTENT_SESSIONS_ENABLED: 'false' }), undefined);
  const enabled = { ADMIN_PERSISTENT_SESSIONS_ENABLED: 'true', ADMIN_SESSION_ORIGIN: origin };
  for (const overrides of [{ ADMIN_PERSISTENT_SESSIONS_ENABLED: 'on' }, { ADMIN_SESSION_ORIGIN: origin + '/' },
    { ADMIN_SESSION_ORIGIN: 'http://localhost:5173', NODE_ENV: 'production' }, { ADMIN_SESSION_ORIGIN: 'null' },
    { ADMIN_PERSISTENT_SESSION_PROTOCOL: 'unknown' }]) {
    assert.deepEqual(createAdminPersistentSessions({}, staff, { ...enabled, ...overrides }), {});
  }
  assert.deepEqual(createAdminPersistentSessions({}, undefined, enabled), {});
  assert.equal(createAdminPersistentSessions({}, staff, enabled).localHttp, false);
  assert.equal(createAdminPersistentSessions({}, staff, enabled).protocol, 'tab-v1');
  assert.equal(createAdminPersistentSessions({}, staff, { ...enabled, ADMIN_PERSISTENT_SESSION_PROTOCOL: 'browser-v1' }).protocol, 'browser-v1');
  assert.equal(createAdminPersistentSessions({}, staff, { ...enabled, ADMIN_SESSION_ORIGIN: 'http://localhost:5173' }).localHttp, true);
  const badConfig = await fixture(t, {});
  for (const [method, route] of [['GET', 'me'], ['GET', 'session'], ['POST', 'login'],
    ['POST', 'refresh'], ['POST', 'logout'], ['POST', 'activity']]) {
    const result = await badConfig('admin/auth/' + route, method, { Authorization: 'Bearer ' + token() });
    assert.equal(result.status, 503);
    assert.equal(result.headers.get('cache-control'), 'no-store');
    assert.equal(result.headers.get('set-cookie'), null);
  }
  const disabled = await fixture(t);
  assert.equal((await disabled('admin/auth/me', 'GET', { Authorization: 'Bearer ' + token() })).status, 200);
  assert.equal((await disabled('admin/auth/me', 'GET', { Authorization: 'Bearer ' + token('ADMIN', randomUUID()) })).status, 401);
  assert.equal((await disabled('admin/auth/session')).status, 404);
});

test('credentialed CORS is scoped to the trusted Admin origin and cookie endpoints', async t => {
  const request = await fixture(t, { origin, service: {} }, { origin: '*' });
  for (const route of ['login', 'refresh', 'session', 'logout']) {
    const result = await request('admin/auth/' + route, 'OPTIONS', { Origin: origin, 'Access-Control-Request-Method': 'POST' });
    assert.equal(result.status, 204);
    assert.equal(result.headers.get('access-control-allow-credentials'), 'true');
    assert.equal(result.headers.get('access-control-allow-origin'), origin);
    assert.match(result.headers.get('access-control-allow-headers'), /X-FitPod-Tab/);
  }
  for (const path of ['admin/auth/activity', 'admin/auth/me', 'cafe/auth/me', 'auth/me', 'admin/bookings']) {
    const result = await request(path, 'OPTIONS', { Origin: origin, 'Access-Control-Request-Method': 'GET' });
    assert.equal(result.headers.get('access-control-allow-credentials'), null);
  }
  const wrong = await request('admin/auth/refresh', 'OPTIONS', { Origin: 'https://other.example.test', 'Access-Control-Request-Method': 'POST' });
  assert.equal(wrong.headers.get('access-control-allow-origin'), null);
  assert.match(wrong.headers.get('vary'), /Origin/i);
  assert.equal((await request('admin/bookings')).status, 404);
});

test('same-origin status requires exact authority and browser metadata when Origin is absent', async t => {
  const request = await fixture(t, { origin, service: { status: async () => true } });
  const headers = { Host: 'admin.example.test', 'Sec-Fetch-Site': 'same-origin', 'X-FitPod-Staff-Request': '1',
    'X-FitPod-Tab': tab, Cookie: cookie };
  assert.equal(await request.rawStatus('admin/auth/session', 'GET', headers), 204);
  for (const override of [{ Host: 'other.example.test' }, { 'Sec-Fetch-Site': 'same-site' }, { Origin: 'null' },
    { 'X-FitPod-Staff-Request': '' }]) {
    assert.equal(await request.rawStatus('admin/auth/session', 'GET', { ...headers, ...override }), 403);
  }
  assert.equal(await request.rawStatus('admin/auth/refresh', 'POST', headers), 403);
});

test('session probes have a separate budget and give a retry deadline without blocking refresh', async t => {
  const request = await fixture(t, { origin, service: {
    status: async () => true,
    refresh: async () => ({ error: 'STAFF_REFRESH_CONFLICT' }),
  } });
  const headers = { Origin: origin, 'X-FitPod-Staff-Request': '1', 'X-FitPod-Tab': tab, Cookie: cookie };
  for (let i = 0; i < 30; i++) {
    assert.equal(await request.rawStatus('admin/auth/session', 'GET', headers), 204);
  }
  const limited = await request('admin/auth/session', 'GET', headers);
  assert.equal(limited.status, 429);
  assert.equal(limited.headers.get('retry-after'), '60');
  assert.equal(limited.headers.get('cache-control'), 'no-store');
  assert.equal((await limited.json()).data.code, 'STAFF_SESSION_RATE_LIMITED');
  assert.equal(await request.rawStatus('admin/auth/refresh', 'POST', headers), 409);
});

test('overlap and uncertain commit responses carry no credentials or cookies', async t => {
  const error = async () => { throw new Error('private SQL and request detail'); };
  const request = await fixture(t, { origin, service: {
    refresh: async () => ({ error: 'STAFF_REFRESH_CONFLICT' }), logout: error, status: error,
  } });
  const headers = { Origin: origin, 'X-FitPod-Staff-Request': '1', 'X-FitPod-Tab': tab, Cookie: cookie };
  for (const [path, method, code, status] of [
    ['refresh', 'POST', 'STAFF_REFRESH_CONFLICT', 409],
    ['session', 'GET', 'STAFF_SESSION_UNAVAILABLE', 503],
    ['logout', 'POST', 'STAFF_SESSION_UNAVAILABLE', 503],
  ]) {
    const result = await request('admin/auth/' + path, method, headers);
    assert.equal(result.status, status);
    assert.equal(result.headers.get('set-cookie'), null);
    assert.equal(result.headers.get('cache-control'), 'no-store');
    assert.equal(result.headers.get('access-control-expose-headers'), 'Retry-After');
    assert.equal((await result.json()).data.code, code);
  }
  assert.equal((await request('admin/auth/refresh', 'POST', headers, '{}')).status, 400);
});
