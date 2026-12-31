const assert = require('node:assert/strict');
const { createHash, randomBytes, randomUUID } = require('node:crypto');
const { once } = require('node:events');
const test = require('node:test');
const jwt = require('jsonwebtoken');
const { createStaffAuthorizationConfig } = require('../src/modules/staff/config/staffAuthorizationConfig');
const requireAdminAuth = require('../src/modules/staff/middleware/requireAdminAuth');

const appPath = require.resolve('../src/app');
const databasePath = require.resolve('../src/shared/db/db');

test('valid staff configuration decodes the key and delegates bound reads to the supplied pool', async () => {
  const key = randomBytes(32);
  const userId = randomUUID();
  const identity = { id: userId, user_type: 'STAFF', role: 'ADMIN' };
  const digest = createHash('sha256').update('fixture').digest('hex');
  const pool = {
    async query(sql, values) {
      assert.equal(this, pool);
      assert.match(sql, /^\s*SELECT\b/);
      assert.match(sql, /\$1\b/);
      if (sql.includes('public.revoked_auth_sessions')) {
        assert.deepEqual(values, [digest]);
        return { rowCount: 1, rows: [{ revoked: false }] };
      }
      assert.match(sql, /public.staff_profiles/);
      assert.match(sql, /public.roles/);
      assert.deepEqual(values, [userId]);
      return { rowCount: 1, rows: [identity] };
    },
  };
  const { signingKey, identityRepository, revocationRepository } = createStaffAuthorizationConfig(pool, {
    STAFF_JWT_SIGNING_KEY: key.toString('base64url'), JWT_SECRET: randomBytes(32).toString('hex'),
  });
  assert.ok(Buffer.isBuffer(signingKey));
  assert.deepEqual(signingKey, key);
  assert.equal(await revocationRepository.isRevoked(digest), false);
  assert.deepEqual(await identityRepository.findEligibleStaff(userId), identity);
});

test('cancelling a grants read discards its connection exactly once and a later read succeeds', async () => {
  const releases = [];
  const userId = randomUUID();
  const controller = new AbortController();
  let started;
  const pending = new Promise(resolve => { started = resolve; });
  const pool = {
    options: {},
    async connect() {
      return {
        async query() {
          if (releases.length === 0) {
            started();
            return new Promise(() => {});
          }
          return { rowCount: 1, rows: [{ authVersion: randomUUID(), permissions: ['admin.portal.access'] }] };
        },
        release(discard) { releases.push(discard); },
      };
    },
  };
  const { identityRepository } = createStaffAuthorizationConfig(pool, {
    STAFF_JWT_SIGNING_KEY: randomBytes(32).toString('base64url'),
  });
  const read = identityRepository.findAdminAccess(userId, 'SUPER_ADMIN', { signal: controller.signal });
  await pending;
  controller.abort();
  await assert.rejects(read, { name: 'AbortError' });
  const result = await identityRepository.findAdminAccess(userId, 'SUPER_ADMIN', { signal: new AbortController().signal });
  assert.deepEqual(result.permissions, ['admin.portal.access']);
  assert.deepEqual(releases, [true, undefined]);
});

test('missing staff key leaves authorization unavailable even when the general key exists', () => {
  assert.equal(createStaffAuthorizationConfig(null, { JWT_SECRET: randomBytes(32).toString('hex') }), undefined);
});

test('configuration rejects malformed, noncanonical, short and repeated-byte keys', () => {
  const key = randomBytes(32).toString('base64url');
  for (const value of ['', `${key}=`, `${key}\n`, 'invalid/+', 'a',
    randomBytes(31).toString('base64url'), Buffer.alloc(32).toString('base64url')]) {
    assert.throws(() => createStaffAuthorizationConfig(null, { STAFF_JWT_SIGNING_KEY: value }),
      /STAFF_JWT_SIGNING_KEY must/);
  }
});

test('configuration rejects reuse of the general key, including equivalent HS256 keys', () => {
  const generalKey = randomBytes(20).toString('hex');
  const bytes = Buffer.from(generalKey);
  const longerGeneralKey = randomBytes(40).toString('hex');
  const key = randomBytes(32).toString('base64url');
  for (const [staffKey, jwtSecret] of [
    [key, key],
    [bytes.toString('base64url'), generalKey],
    [Buffer.concat([bytes, Buffer.alloc(4)]).toString('base64url'), generalKey],
    [createHash('sha256').update(longerGeneralKey).digest('base64url'), longerGeneralKey],
  ]) {
    assert.throws(() => createStaffAuthorizationConfig(null, { STAFF_JWT_SIGNING_KEY: staffKey, JWT_SECRET: jwtSecret }),
      /must be independent of JWT_SECRET/);
  }
});

test('app composes staff auth with the existing pool, fails closed, and preserves customer sessions', async (t) => {
  const previousDb = require.cache[databasePath];
  const previousApp = require.cache[appPath];
  const previousEnv = Object.fromEntries(['JWT_SECRET', 'STAFF_JWT_SIGNING_KEY', 'NODE_ENV'].map(key => [key, process.env[key]]));
  t.after(() => {
    for (const [key, value] of Object.entries(previousEnv)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    if (previousDb) require.cache[databasePath] = previousDb;
    else delete require.cache[databasePath];
    if (previousApp) require.cache[appPath] = previousApp;
    else delete require.cache[appPath];
  });

  const customer = { id: randomUUID(), name: 'Fixture', email: 'fixture@example.invalid', user_type: 'CUSTOMER', account_status: 'ACTIVE' };
  const adminId = randomUUID();
  const failure = new Error('fixture private database diagnostic');
  const calls = [];
  let failQuery;
  const pool = {
    async connect() { assert.fail('Unexpected database connection'); },
    async query(sql, values) {
      calls.push({ sql, values });
      if (failQuery && sql.includes(failQuery)) throw failure;
      if (sql.includes('public.revoked_auth_sessions')) return { rows: [{ revoked: false }], rowCount: 1 };
      if (sql.includes('public.staff_profiles')) return { rows: [{ id: adminId, user_type: 'STAFF', role: 'ADMIN' }], rowCount: 1 };
      if (sql.includes('FROM revoked_auth_sessions')) return { rows: [], rowCount: 0 };
      if (sql.includes('FROM users')) return { rows: [customer], rowCount: 1 };
      assert.fail('Unexpected query');
    },
  };
  require.cache[databasePath] = { id: databasePath, filename: databasePath, loaded: true, exports: pool };
  process.env.JWT_SECRET = randomBytes(32).toString('hex');
  const key = randomBytes(32);
  const encodedKey = key.toString('base64url');
  const staffToken = jwt.sign({ userId: adminId, userType: 'STAFF', role: 'ADMIN', purpose: 'staff-access' }, key, {
    algorithm: 'HS256', issuer: 'fitpod', audience: 'fitpod-admin', jwtid: randomUUID(), expiresIn: 900,
  });
  const customerToken = jwt.sign({ userId: customer.id }, process.env.JWT_SECRET, { expiresIn: 60 });
  const warn = t.mock.method(console, 'warn', () => {});

  function loadApp(staffKey) {
    if (staffKey === undefined) delete process.env.STAFF_JWT_SIGNING_KEY;
    else process.env.STAFF_JWT_SIGNING_KEY = staffKey;
    delete require.cache[appPath];
    return require(appPath);
  }

  async function checkGuard(app, token) {
    const req = { app, headers: { authorization: `Bearer ${token}` } };
    const res = {
      set() { return this; },
      status(code) { this.code = code; return this; },
      json(body) { this.body = body; return this; },
    };
    let granted = false;
    await requireAdminAuth(req, res, () => { granted = true; });
    return { granted, user: req.user, status: res.code, code: res.body?.data?.code };
  }

  const missing = loadApp();
  assert.equal(missing.locals.staffAuthorization, undefined);
  assert.deepEqual(await checkGuard(missing, staffToken), {
    granted: false, user: undefined, status: 503, code: 'STAFF_AUTH_UNAVAILABLE',
  });
  const invalid = loadApp(encodedKey + '=');
  assert.equal(invalid.locals.staffAuthorization, undefined);
  assert.equal((await checkGuard(invalid, staffToken)).status, 503);
  assert.equal(calls.length, 0);
  assert.deepEqual(warn.mock.calls.map(call => call.arguments), [[
    'Staff authorization unavailable: invalid STAFF_JWT_SIGNING_KEY configuration.',
  ]]);

  const configured = loadApp(encodedKey);
  assert.deepEqual(configured.locals.staffAuthorization.signingKey, key);
  assert.equal(calls.length, 0);
  const restoreNodeEnv = process.env.NODE_ENV;
  process.env.NODE_ENV = 'development';
  failure.code = '53300';
  for (const stage of ['public.revoked_auth_sessions', 'public.staff_profiles']) {
    failQuery = stage;
    assert.deepEqual(await checkGuard(configured, staffToken), {
      granted: false, user: undefined, status: 503, code: 'STAFF_AUTH_UNAVAILABLE',
    });
  }
  assert.deepEqual(warn.mock.calls.slice(-2).map(call => call.arguments), [
    ['Staff authorization unavailable', { audience: 'fitpod-admin', stage: 'token-revocation', category: '53300' }],
    ['Staff authorization unavailable', { audience: 'fitpod-admin', stage: 'identity', category: '53300' }],
  ]);
  if (restoreNodeEnv === undefined) delete process.env.NODE_ENV;
  else process.env.NODE_ENV = restoreNodeEnv;
  failQuery = undefined;
  assert.deepEqual(await checkGuard(configured, staffToken), {
    granted: true, user: { id: adminId, userId: adminId, userType: 'STAFF', role: 'ADMIN' },
    status: undefined, code: undefined,
  });
  assert.equal((await checkGuard(configured, customerToken)).status, 401);

  for (const app of [missing, invalid, configured]) {
    const server = app.listen(0, '127.0.0.1');
    await once(server, 'listening');
    try {
      const base = `http://127.0.0.1:${server.address().port}/api`;
      const me = await fetch(base + '/auth/me', { headers: { Authorization: `Bearer ${customerToken}` } });
      assert.equal(me.status, 200);
      assert.equal((await me.json()).data.id, customer.id);
      for (const suffix of ['?podId=invalid', '/summary?podId=invalid', '/invalid-id', '/calendar', '/export/preview', '/export.csv']) {
        const response = await fetch(base + '/admin/bookings' + suffix, { headers: { Authorization: `Bearer ${staffToken}` } });
        assert.equal(response.status, app === configured ? 400 : 503);
        assert.equal(response.headers.get('cache-control'), 'no-store');
        await response.text();
      }
    } finally {
      await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
    }
  }
  const authVersion = randomUUID();
  const auth = configured.locals.staffAuthorization;
  const originalIdentity = auth.identityRepository.findEligibleStaff;
  const systemToken = jwt.sign({ userId: adminId, userType: 'STAFF', role: 'SYSTEM_ADMIN', authVersion,
    purpose: 'staff-access' }, key, { algorithm: 'HS256', issuer: 'fitpod', audience: 'fitpod-admin',
    jwtid: randomUUID(), expiresIn: 900 });
  auth.identityRepository.findEligibleStaff = async () => ({ id: adminId, user_type: 'STAFF', role: 'SYSTEM_ADMIN' });
  // Even an erroneous database grant cannot expand the technical allowlist.
  auth.identityRepository.findAdminAccess = async () => ({ authVersion, permissions: [
    'admin.portal.access', 'admin.portal.full_access', 'admin.bookings.export', 'admin.cafe_sales.read',
    'admin.cafe_orders.read', 'admin.promotions.read',
    'admin.cms.publish', 'admin.chatbot.publish', 'admin.pricing.update', 'admin.admin_membership.manage',
    'admin.pods.read', 'admin.booking_config.update',
  ] });
  const protectedServer = configured.listen(0,'127.0.0.1');
  await once(protectedServer,'listening');
  try {
    const base = 'http://127.0.0.1:' + protectedServer.address().port + '/api/';
    for (const [method, path] of [
      ['GET','admin/bookings/export.csv'], ['GET','admin/bookings'], ['GET','admin/booking-pricing'],
      ['POST','admin/booking-rules/publish'], ['PATCH','admin/pod-booking-configurations/' + adminId],
      ['GET','admin/pods'], ['PATCH','admin/pods/' + adminId], ['GET','cafe/admin/orders'],
      ['GET','cafe/admin/reports'], ['GET','cafe/admin/promotions'], ['POST','cafe/admin/promotions'],
      ['POST','admin/website-contents/home/publish'],
      ['POST','admin/chatbot/knowledge/' + adminId + '/publish'],
    ]) {
      const response = await fetch(base + path, { method, headers: { Authorization: 'Bearer ' + systemToken,
        'Content-Type': 'application/json', 'X-Role': 'SUPER_ADMIN' }, body: method === 'GET' ? undefined : '{}' });
      assert.equal(response.status, 403, path);
      await response.text();
    }
  } finally {
    auth.identityRepository.findEligibleStaff = originalIdentity;
    await new Promise(resolve => protectedServer.close(resolve));
  }
  const { createCustomerApi } = require('../src/config/localCustomerApi');
  const mobile = createCustomerApi(configured, { lan: true, simpleLan: true, simpleSubnet: () => true });
  const server = mobile.listen(0, '127.0.0.1');
  await once(server, 'listening');
  try {
    const base = `http://127.0.0.1:${server.address().port}/api`;
    const me = await fetch(base + '/auth/me', { headers: { Authorization: `Bearer ${customerToken}` } });
    assert.equal(me.status, 200);
    const denied = await fetch(base + '/wallet');
    assert.equal(denied.status, 401);
    assert.equal((await fetch(base + '/admin/roles')).status, 404);
    assert.equal((await fetch(base + '/staff/auth/me')).status, 404);
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
});
