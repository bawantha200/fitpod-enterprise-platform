import assert from 'node:assert/strict';
import test from 'node:test';
import { Buffer } from 'node:buffer';
import { createAdminAuthApi } from '../src/admin/auth/adminAuthApi.js';
import { DEFAULT_ADMIN_PATH, safeAdminReturnPath } from '../src/admin/auth/adminReturnPath.js';
import { createAdminSession } from '../src/admin/auth/adminSession.js';
import { createPortalTransport, PortalApiError } from '../src/shared/services/api/portalTransport.js';

const user = { id: '0ed01532-b67a-4800-abd4-7931893d4c77', userType: 'STAFF', role: 'ADMIN',
  name: 'Example Operator', email: 'operator@example.invalid', employeeCode: 'TEST-1' };
const credentials = { email: ' Operator@Example.Invalid ', password: ' fixture password  ' };
const token = 'fixture.header.signature';
const loginData = { accessToken: token, tokenType: 'Bearer', expiresIn: 900, user };
const response = data => ({ status: 200, data: { success: true, data } });

function fixture(overrides = {}) {
  let now = 20_000;
  const calls = [];
  const api = {
    async login(...args) { calls.push(['login', ...args]); return { token, expiresIn: 900, userId: user.id }; },
    async identity(...args) { calls.push(['identity', ...args]); return user; },
    async logout(...args) { calls.push(['logout', ...args]); },
    async request(...args) { calls.push(['request', ...args]); return { status: 200 }; },
    ...overrides,
  };
  return { session: createAdminSession(api, () => now), calls, advance: ms => { now += ms; } };
}

test('staff transport isolates namespaces, disallows redirects and cross-origin path overrides, and does not read Customer storage', async () => {
  const outbound = [];
  const adapter = async config => { outbound.push(config); return response(null); };
  const transport = createPortalTransport('admin', { origin: 'https://web.example.invalid', configuredUrl: 'https://api.example.invalid/', adapter });
  const cafe = createPortalTransport('cafe', { origin: 'https://web.example.invalid', adapter });
  await transport({ path: '/bookings/export.csv', headers: { Authorization: 'customer token' }, url: 'https://untrusted.invalid' }, token);
  await cafe({ path: '/auth/me' });
  assert.equal(outbound[0].url, 'https://api.example.invalid/api/admin/bookings/export.csv');
  assert.equal(outbound[0].headers.get('Authorization'), 'Bearer ' + token);
  assert.equal(outbound[0].withCredentials, false);
  assert.equal(outbound[0].fetchOptions.redirect, 'error');
  assert.equal(outbound[1].url, 'https://web.example.invalid/api/cafe/auth/me');
  assert.equal(outbound[1].headers.has('Authorization'), false);
  await cafe({ path: '/admin/items' }, token);
  assert.equal(outbound[2].url, 'https://web.example.invalid/api/cafe/admin/items');
  assert.equal(outbound[2].headers.get('Authorization'), 'Bearer ' + token);
  for (const path of ['https://untrusted.invalid', '//untrusted.invalid', '/../cafe/auth/me', '/%2e%2e/cafe/auth/me', '/auth\\me']) {
    await assert.rejects(transport({ path }, token), { kind: 'configuration' });
  }
  const insecure = createPortalTransport('admin', { origin: 'https://web.example.invalid', configuredUrl: 'http://api.example.invalid', adapter });
  await assert.rejects(insecure({ path: '/auth/me' }, token), { kind: 'configuration' });
  assert.equal(outbound.length, 3);
});

test('Admin transport forwards only Page Settings upload headers and retains its bearer credential', async () => {
  let outbound;
  const adapter = async config => { outbound = config; return response({ uploaded: true }); };
  const transport = createPortalTransport('admin', { origin: 'https://web.example.invalid', adapter });
  const body = new Blob([Buffer.from([1, 2, 3])], { type: 'image/png' });
  await transport({ path: '/website-contents/home/images', method: 'POST', data: body, timeout: 60_000,
    headers: { 'Content-Type': 'image/png', 'X-Website-Content-Field': 'sections.hero.backgroundImage',
      'X-Website-Content-Version': '4', Authorization: 'Bearer forged', Cookie: 'nope', 'X-FitPod-Staff-Request': 'forged' } }, token);
  assert.equal(outbound.headers.get('Authorization'), `Bearer ${token}`);
  assert.equal(outbound.headers.get('Content-Type'), 'image/png');
  assert.equal(outbound.headers.get('X-Website-Content-Field'), 'sections.hero.backgroundImage');
  assert.equal(outbound.headers.get('X-Website-Content-Version'), '4');
  assert.equal(outbound.headers.has('Cookie'), false);
  assert.equal(outbound.headers.has('X-FitPod-Staff-Request'), false);
  assert.equal(outbound.timeout, 60_000);
  assert.equal(outbound.data, body);
});

test('shared Admin session selects the Café namespace without exposing its in-memory token', async () => {
  const adminRequests = [];
  const cafeRequests = [];
  const api = createAdminAuthApi(async (options, suppliedToken) => {
    adminRequests.push({ options, suppliedToken });
    if (options.path === '/auth/login') return response(loginData);
    if (options.path === '/auth/me') return response(user);
    if (options.path === '/auth/logout') return response(null);
    return response({ ok: true });
  }, {
    cafeTransport: async (options, suppliedToken) => {
      cafeRequests.push({ options, suppliedToken });
      return response([]);
    },
  });
  const session = createAdminSession(api, () => 20_000);

  await session.login(credentials);
  const result = await session.request({ namespace: 'cafe', path: '/admin/categories' });
  await session.request({ path: '/bookings' });
  assert.deepEqual(result.data.data, []);
  assert.deepEqual(cafeRequests[0], {
    options: { path: '/admin/categories', signal: cafeRequests[0].options.signal }, suppliedToken: token,
  });
  assert.equal(adminRequests.at(-1).options.path, '/bookings');
  assert.equal(adminRequests.at(-1).suppliedToken, token);
  assert.equal(JSON.stringify(session.getSnapshot()).includes(token), false);
  await session.logout();
  assert.equal(session.getSnapshot().status, 'signed-out');
});

test('the unified Admin session cannot enter protected routes with a non-Admin identity', async () => {
  for (const identity of [{ ...user, role: 'CAFE_STAFF' }, { ...user, userType: 'CUSTOMER' }, null]) {
    const api = createAdminAuthApi(async ({ path }) => response(path === '/auth/login' ? loginData : identity));
    const session = createAdminSession(api, () => 20_000);
    await assert.rejects(session.login(credentials), { kind: 'response' });
    assert.equal(session.getSnapshot().status, 'signed-out');
    assert.equal(session.getSnapshot().user, undefined);
  }
});

test('login, identity and bodyless logout map the exact staff contract', async () => {
  const calls = [];
  const api = createAdminAuthApi(async (...args) => {
    calls.push(args);
    return response([loginData, { ...user, passwordHash: 'unused' }, null][calls.length - 1]);
  });
  const signal = new AbortController().signal;
  const login = await api.login(credentials, signal);
  assert.deepEqual(calls[0], [{ path: '/auth/login', method: 'POST', signal,
    data: { email: 'operator@example.invalid', password: credentials.password } }]);
  assert.deepEqual(login, { token, expiresIn: 900, userId: user.id });
  assert.deepEqual(await api.identity(login.token, signal), user);
  await api.logout(login.token, signal);
  assert.deepEqual(calls.slice(1), [[{ path: '/auth/me', signal }, token], [{ path: '/auth/logout', method: 'POST', signal }, token]]);
});

test('accepts both verified administrator identities', async () => {
  for (const role of ['SUPER_ADMIN', 'SYSTEM_ADMIN']) {
    const identity = { ...user, role };
    const api = createAdminAuthApi(async request => response(request.path === '/auth/login'
      ? { ...loginData, user: identity } : identity));
    const login = await api.login(credentials);
    assert.deepEqual(await api.identity(login.token), identity);
  }
});

test('identity retains only well-formed effective Admin grants', async () => {
  const permissions = ['admin.system.health', 'admin.portal.access', 'admin.portal.access'];
  const api = createAdminAuthApi(async () => response({ ...user, role: 'SYSTEM_ADMIN', permissions }));
  assert.deepEqual((await api.identity(token)).permissions, ['admin.portal.access', 'admin.system.health']);
  const invalid = createAdminAuthApi(async () => response({ ...user, permissions: ['operations.inventory.read'] }));
  await assert.rejects(invalid.identity(token), { kind: 'response' });
});

test('rejects malformed login responses and missing, Customer, or Café identity', async () => {
  for (const data of [null, { ...loginData, expiresIn: 901 }, { ...loginData, accessToken: 'invalid' },
    { ...loginData, tokenType: 'Basic' }, { ...loginData, user: { ...user, role: 'CAFE_STAFF' } }]) {
    await assert.rejects(createAdminAuthApi(async () => response(data)).login(credentials), { kind: 'response' });
  }
  for (const data of [null, { ...user, name: null }, { ...user, userType: 'CUSTOMER' }, { ...user, role: 'CAFE_STAFF' }]) {
    await assert.rejects(createAdminAuthApi(async () => response(data)).identity(token), { kind: 'response' });
  }
});

test('maps HTTP and network failures without disclosing diagnostics or credentials', async () => {
  for (const [status, kind] of [[400, 'input'], [401, 'unauthorized'], [403, 'forbidden'], [413, 'input'],
    [415, 'input'], [429, 'limited'], [503, 'unavailable'], [undefined, 'network']]) {
    const before = Date.now();
    const adapter = async () => { throw Object.assign(new Error(token), { response: status && { status, headers: { 'retry-after': '7' }, data: token } }); };
    const transport = createPortalTransport('admin', { origin: 'https://web.example.invalid', adapter });
    await assert.rejects(transport({ path: '/auth/login' }), error => {
      assert.equal(error.kind, kind);
      assert.equal(error.status, status);
      if (status === 429) assert.ok(error.retryAt >= before + 7000);
      assert.doesNotMatch(String(error) + JSON.stringify(error), /fixture.header.signature/);
      return true;
    });
  }
});

test('return paths allow internal Admin pages and reject traversal, external, Customer and login URLs', () => {
  assert.equal(safeAdminReturnPath('/admin/bookings?day=30#calendar'), '/admin/bookings?day=30#calendar');
  assert.equal(safeAdminReturnPath('/admin/users/nested'), '/admin/users/nested');
  assert.equal(safeAdminReturnPath('/admin/cafe/menu'), '/admin/cafe/menu');
  assert.equal(safeAdminReturnPath('/admin/reports/cafe'), '/admin/reports/cafe');
  assert.equal(safeAdminReturnPath('/cafe-portal/admin'), '/admin/cafe/menu');
  assert.equal(safeAdminReturnPath('/cafe-portal/admin/menu'), '/admin/cafe/menu');
  assert.equal(safeAdminReturnPath('/cafe-portal/admin/categories?sort=name#categories'), '/admin/cafe/categories?sort=name#categories');
  assert.equal(safeAdminReturnPath('/cafe-portal/admin/orders/'), '/admin/orders');
  assert.equal(safeAdminReturnPath('/cafe-portal/admin/reports'), '/admin/reports/cafe');
  for (const path of ['https://untrusted.invalid/admin', '//untrusted.invalid', '/cafe', '/admin-cafe',
    '/admin/login?next=other', '/admin/LOGIN/', '/admin/../cafe', '/admin/%252e%252e/cafe', '/admin\\cafe', '/admin\n/cafe',
    '/cafe-portal/admin/../../admin', '/cafe-portal/admin/login', '/cafe-portal/admin/unknown', '//evil.invalid/cafe-portal/admin/menu']) {
    assert.equal(safeAdminReturnPath(path), DEFAULT_ADMIN_PATH);
  }
});

test('session remains locked until identity verification and blocks duplicate login submissions', async () => {
  const identity = Promise.withResolvers();
  const { session, calls } = fixture({ identity: () => identity.promise });
  const login = session.login(credentials);
  assert.equal(session.getSnapshot().status, 'signing-in');
  await assert.rejects(session.request({ path: '/bookings' }), { kind: 'unauthorized' });
  await assert.rejects(session.login(credentials), { kind: 'cancelled' });
  assert.equal(calls.filter(([type]) => type === 'login').length, 1);
  identity.resolve(user);
  await login;
  assert.equal(session.getSnapshot().status, 'signed-in');
  assert.equal(session.getSnapshot().user, user);
  assert.ok(!JSON.stringify(session.getSnapshot()).includes(token));
});

test('an identity mismatch clears the session and a fresh model starts signed out', async () => {
  const { session } = fixture({ identity: async () => ({ ...user, id: 'some-other-account' }) });
  await assert.rejects(session.login(credentials), { kind: 'response' });
  assert.equal(session.getSnapshot().status, 'signed-out');
  const { session: original } = fixture();
  await original.login(credentials);
  assert.equal(fixture().session.getSnapshot().status, 'signed-out');
});

test('expired sessions are discarded by the focus hook target or before a request', async () => {
  const { session, calls, advance } = fixture();
  await session.login(credentials);
  advance(899_999);
  session.checkExpiry();
  assert.equal(session.getSnapshot().status, 'signed-in');
  advance(1);
  await assert.rejects(session.request({ path: '/bookings' }), { kind: 'unauthorized' });
  assert.equal(calls.filter(([type]) => type === 'request').length, 0);
  await session.login(credentials);
  advance(901_000);
  session.checkExpiry();
  assert.equal(session.getSnapshot().status, 'signed-out');
});

test('logout suspends access, cancels outstanding calls, and allows retry after a failed write', async () => {
  const pendingRequest = Promise.withResolvers();
  const pendingLogout = Promise.withResolvers();
  let attempts = 0;
  let signal;
  const { session } = fixture({ request: options => { signal = options.signal; return pendingRequest.promise; },
    logout: () => ++attempts === 1 ? pendingLogout.promise : Promise.resolve() });
  await session.login(credentials);
  const request = assert.rejects(session.request({ path: '/bookings' }), { kind: 'cancelled' });
  const logout = session.logout();
  assert.equal(signal.aborted, true);
  assert.equal(session.getSnapshot().status, 'signing-out');
  await session.logout();
  pendingRequest.resolve({ data: 'stale data' });
  pendingLogout.reject(new PortalApiError('unavailable', { status: 503 }));
  await Promise.all([request, logout]);
  assert.equal(session.getSnapshot().status, 'logout-failed');
  await assert.rejects(session.request({ path: '/bookings' }), { kind: 'unauthorized' });
  await session.logout();
  assert.equal(attempts, 2);
  assert.equal(session.getSnapshot().status, 'signed-out');
});

test('revoked-token 401 ends logout and 403 clears the active identity', async () => {
  const { session } = fixture({ logout: async () => { throw new PortalApiError('unauthorized'); },
    request: async () => { throw new PortalApiError('forbidden'); } });
  await session.login(credentials);
  await session.logout();
  assert.equal(session.getSnapshot().status, 'signed-out');
  await session.login(credentials);
  await assert.rejects(session.request({ path: '/bookings' }), { kind: 'forbidden' });
  assert.deepEqual(session.getSnapshot(), { status: 'forbidden' });
});

test('late identity or authorization failures cannot restore or clear a newer session', async () => {
  const initial = Promise.withResolvers();
  const staleRequest = Promise.withResolvers();
  let identities = 0;
  const { session } = fixture({ identity: () => ++identities === 1 ? initial.promise : Promise.resolve(user),
    request: () => staleRequest.promise });
  const obsolete = assert.rejects(session.login(credentials), { kind: 'cancelled' });
  await Promise.resolve();
  session.signOutLocally();
  await session.login(credentials);
  initial.resolve(user);
  await obsolete;
  const request = assert.rejects(session.request({ path: '/bookings' }), { kind: 'cancelled' });
  session.signOutLocally();
  await session.login(credentials);
  staleRequest.reject(new PortalApiError('unauthorized'));
  await request;
  assert.equal(session.getSnapshot().status, 'signed-in');
});
