const assert = require('node:assert/strict');
const { createHash, randomBytes, randomUUID } = require('node:crypto');
const { once } = require('node:events');
const test = require('node:test');
const jwt = require('jsonwebtoken');
const { cafeCredentialBinding } = require('../src/modules/staff/services/cafeCredentialBinding');

const appPath = require.resolve('../src/app');
const dbPath = require.resolve('../src/shared/db/db');
const key = randomBytes(32);
const customerKey = randomBytes(32).toString('hex');
const admin = { id: randomUUID(), name: 'Admin Fixture', email: 'admin@example.invalid', user_type: 'STAFF', role: 'ADMIN', employee_code: 'ADMIN-01' };
const cafe = { id: randomUUID(), name: 'Cafe Fixture', email: 'cafe@example.invalid', user_type: 'STAFF', role: 'CAFE_STAFF', employee_code: 'CAFE-01' };
const digest = token => createHash('sha256').update(token).digest('hex');
const staffToken = (account, lifetime = 900) => {
  const tokenId = randomUUID();
  return jwt.sign({
    userId: account.id, userType: 'STAFF', role: account.role, purpose: 'staff-access',
    ...(account.role === 'CAFE_STAFF' && { credentialBinding: cafeCredentialBinding(key, tokenId, 'private-hash') }),
  }, key, { issuer: 'fitpod', audience: account.role === 'ADMIN' ? 'fitpod-admin' : 'fitpod-cafe',
    subject: account.id, jwtid: tokenId, expiresIn: lifetime });
};

async function startApp(t) {
  const prior = { app: require.cache[appPath], db: require.cache[dbPath],
    STAFF_JWT_SIGNING_KEY: process.env.STAFF_JWT_SIGNING_KEY, JWT_SECRET: process.env.JWT_SECRET };
  const accounts = new Map([[admin.id, { ...admin }], [cafe.id, { ...cafe }]]);
  const revoked = new Map();
  const writes = [];
  const state = { fail: null, drift: null, insertBarrier: null };
  const pool = { connect() { throw new Error('Unexpected transaction in Staff auth fixture'); }, async query(sql, values) {
    if (sql.includes('SELECT EXISTS')) {
      if (state.fail === 'revocation-read') throw new Error('private revocation failure');
      return { rows: [{ revoked: revoked.has(values[0]) }], rowCount: 1 };
    }
    if (sql.includes('INSERT INTO public.revoked_auth_sessions')) {
      if (state.fail === 'revocation-write') throw new Error('private revocation write failure');
      assert.match(sql, /ON CONFLICT \(token_hash\) DO UPDATE[\s\S]+GREATEST/);
      writes.push(values);
      if (state.insertBarrier) await state.insertBarrier();
      revoked.set(values[0], Math.max(values[1], revoked.get(values[0]) ?? 0));
      return { rowCount: 1 };
    }
    assert.match(sql, /u\.account_status = 'ACTIVE'[\s\S]+u\.deleted_at IS NULL/);
    const account = accounts.get(values[0]);
    if (sql.includes('sp.employee_code')) {
      if (state.fail === 'identity-projection') throw new Error('private identity failure');
      assert.match(sql, /WHERE u\.id = \$1::uuid AND r\.name = \$2/);
      if (state.drift) Object.assign(account, state.drift);
      if (account?.role !== values[1]) return { rows: [], rowCount: 0 };
    }
    if (state.fail === 'identity-read') throw new Error('private account failure');
    if (!account || account.deleted || account.inactive) return { rows: [], rowCount: 0 };
    return { rows: [{ ...account, password_hash: 'private-hash', token: 'private-data' }], rowCount: 1 };
  } };

  require.cache[dbPath] = { id: dbPath, filename: dbPath, loaded: true, exports: pool };
  delete require.cache[appPath];
  process.env.STAFF_JWT_SIGNING_KEY = key.toString('base64url');
  process.env.JWT_SECRET = customerKey;
  const app = require(appPath);
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(async () => {
    await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
    for (const name of ['STAFF_JWT_SIGNING_KEY', 'JWT_SECRET']) {
      if (prior[name] === undefined) delete process.env[name];
      else process.env[name] = prior[name];
    }
    for (const [path, cached] of [[appPath, prior.app], [dbPath, prior.db]]) {
      if (cached) require.cache[path] = cached;
      else delete require.cache[path];
    }
  });
  const base = `http://127.0.0.1:${server.address().port}`;
  const request = (path, token, options = {}) => fetch(base + path, {
    ...options, headers: { ...(token ? { Authorization: 'Bearer ' + token } : {}), ...options.headers },
  });
  return { request, accounts, revoked, writes, state };
}

async function expectResult(response, status, code) {
  assert.equal(response.status, status);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  const body = await response.json();
  assert.equal(body.success, status === 200);
  if (code) assert.equal(body.data.code, code);
  return body.data;
}

test('me returns only safe current identity for both portals and ignores supplied identity', async t => {
  const { request } = await startApp(t);
  for (const [portal, account] of [['admin', admin], ['cafe', cafe]]) {
    const result = await expectResult(await request(`/api/${portal}/auth/me?userId=${randomUUID()}`, staffToken(account)), 200);
    assert.deepEqual(result, { id: account.id, name: account.name, email: account.email,
      userType: 'STAFF', role: account.role, employeeCode: account.employee_code });
  }
});

test('identity denies missing, invalid, expired, revoked, customer and cross-portal credentials', async t => {
  const { request, revoked } = await startApp(t);
  const revokedToken = staffToken(admin);
  revoked.set(digest(revokedToken), jwt.decode(revokedToken).exp);
  const customer = jwt.sign({ userId: randomUUID(), userType: 'CUSTOMER' }, customerKey, { expiresIn: 60 });
  for (const [path, token, code] of [
    ['/api/admin/auth/me', undefined, 'STAFF_AUTH_REQUIRED'], ['/api/admin/auth/me', 'invalid', 'STAFF_AUTH_INVALID'],
    ...[staffToken(admin, -1), revokedToken, customer, staffToken(cafe)].map(token => ['/api/admin/auth/me', token, 'STAFF_AUTH_INVALID']),
    ['/api/cafe/auth/me', staffToken(admin), 'STAFF_AUTH_INVALID'],
  ]) await expectResult(await request(path, token), 401, code);
});

test('current role, suspension and deletion deny identity even when they change after authorization', async t => {
  const { request, accounts, state } = await startApp(t);
  for (const change of [{ inactive: true }, { deleted: true }, { role: 'CAFE_STAFF' }]) {
    accounts.set(admin.id, { ...admin, ...change });
    await expectResult(await request('/api/admin/auth/me', staffToken(admin)), 403, 'STAFF_ACCESS_DENIED');
    accounts.set(admin.id, { ...admin });
    state.drift = change;
    await expectResult(await request('/api/admin/auth/me', staffToken(admin)), 403, 'STAFF_ACCESS_DENIED');
    state.drift = null;
  }
});

test('identity fails closed and sanitizes repository errors at every stage', async t => {
  const { request, state } = await startApp(t);
  for (const [stage, code] of [['revocation-read', 'STAFF_AUTH_UNAVAILABLE'], ['identity-read', 'STAFF_AUTH_UNAVAILABLE'],
    ['identity-projection', 'STAFF_SESSION_UNAVAILABLE']]) {
    state.fail = stage;
    await expectResult(await request('/api/admin/auth/me', staffToken(admin)), 503, code);
  }
});

test('logout revokes only the authenticated digest and exact JWT expiry for each portal', async t => {
  const { request, revoked, writes } = await startApp(t);
  const unrelatedCustomer = jwt.sign({ userId: randomUUID(), userType: 'CUSTOMER' }, customerKey, { expiresIn: 60 });
  for (const [portal, account] of [['admin', admin], ['cafe', cafe]]) {
    const token = staffToken(account);
    const other = staffToken(account);
    const logout = `/api/${portal}/auth/logout`;
    const me = `/api/${portal}/auth/me`;
    assert.equal(await expectResult(await request(logout, token, { method: 'POST' }), 200), null);
    assert.deepEqual(writes.at(-1), [digest(token), jwt.decode(token).exp]);
    await expectResult(await request(me, token), 401, 'STAFF_AUTH_INVALID');
    await expectResult(await request(logout, token, { method: 'POST' }), 401, 'STAFF_AUTH_INVALID');
    await expectResult(await request(me, other), 200);
    assert.ok(!revoked.has(digest(other)));
  }
  assert.equal(writes.length, 2);
  assert.ok(!revoked.has(digest(unrelatedCustomer)));
});

test('cross-portal logout and arbitrary body token cannot revoke another session', async t => {
  const { request, writes } = await startApp(t);
  const adminToken = staffToken(admin);
  const cafeToken = staffToken(cafe);
  const path = '/api/admin/auth/logout';
  await expectResult(await request(path, cafeToken, { method: 'POST' }), 401, 'STAFF_AUTH_INVALID');
  await expectResult(await request(path, adminToken, { method: 'POST', body: JSON.stringify({ token: cafeToken, userId: cafe.id }) }), 400);
  assert.equal(writes.length, 0);
  await expectResult(await request(path + '?userId=' + cafe.id, adminToken, { method: 'POST' }), 200);
  assert.deepEqual(writes, [[digest(adminToken), jwt.decode(adminToken).exp]]);
  await expectResult(await request('/api/cafe/auth/me', cafeToken), 200);
});

test('concurrent authenticated logout is idempotent, while a write failure cannot report success', async t => {
  const { request, state, revoked, writes } = await startApp(t);
  const token = staffToken(admin);
  const submit = () => request('/api/admin/auth/logout', token, { method: 'POST' });
  state.fail = 'revocation-write';
  await expectResult(await submit(), 503, 'STAFF_SESSION_UNAVAILABLE');
  assert.equal(revoked.size, 0);
  await expectResult(await request('/api/admin/auth/me', token), 200);
  state.fail = null;
  const { promise, resolve } = Promise.withResolvers();
  state.insertBarrier = () => {
    if (writes.length === 2) resolve();
    return promise;
  };
  for (const response of await Promise.all([submit(), submit()])) await expectResult(response, 200);
  assert.deepEqual([...revoked], [[digest(token), jwt.decode(token).exp]]);
  await expectResult(await submit(), 401, 'STAFF_AUTH_INVALID');
});

test('unknown URLs and session operations keep private values out of 404s and logs', async t => {
  const captured = ['info', 'warn', 'error', 'log'].map(method => t.mock.method(console, method, () => {}));
  const { request } = await startApp(t);
  const token = staffToken(admin);
  const response = await request('/private-path@example.invalid?q=private-query&token=' + token, token);
  assert.equal(response.status, 404);
  assert.deepEqual(await response.json(), { success: false, message: 'Route not found' });
  const report = await request('/api/admin/bookings/summary?podId=private-query', token);
  assert.equal(report.status, 400);
  assert.equal(report.headers.get('cache-control'), 'no-store');
  await report.text();
  await expectResult(await request('/api/admin/auth/logout', token, { method: 'POST' }), 200);
  const output = JSON.stringify(captured.flatMap(mock => mock.mock.calls.map(call => call.arguments)));
  assert.match(output, /HTTP request/);
  for (const secret of [token, key.toString('base64url'), 'private-query', 'private-path', admin.email]) {
    assert.ok(!output.includes(secret), 'session or unknown route leaked a private value');
  }
});
