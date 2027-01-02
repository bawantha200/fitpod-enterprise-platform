const assert = require('node:assert/strict');
const { randomBytes, randomUUID } = require('node:crypto');
const { once } = require('node:events');
const test = require('node:test');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const requireAdminAuth = require('../src/modules/staff/middleware/requireAdminAuth');
const requireCafeStaffAuth = require('../src/modules/staff/middleware/requireCafeStaffAuth');
const { createStaffLoginService } = require('../src/modules/staff/services/staffLoginService');
const { cafeCredentialBinding } = require('../src/modules/staff/services/cafeCredentialBinding');

const appPath = require.resolve('../src/app');
const dbPath = require.resolve('../src/shared/db/db');
const key = randomBytes(32);
const customerKey = randomBytes(32).toString('hex');
const password = 'staff-password-fixture';
const hash = bcrypt.hashSync(password, 4);
const person = (email, role, fields) => ({
  id: randomUUID(), email, role, profile: true, user_type: 'STAFF', account_status: 'ACTIVE',
  password_hash: hash, ...fields,
});
const admin = person('admin@example.invalid', 'ADMIN');
const cafe = person('cafe@example.invalid', 'CAFE_STAFF');
const customer = person('customer@example.invalid', null, { user_type: 'CUSTOMER' });
const accounts = [admin, cafe, customer,
  person('inactive@example.invalid', 'ADMIN', { account_status: 'INACTIVE' }),
  person('deleted@example.invalid', 'ADMIN', { deleted_at: true }),
  person('no-profile@example.invalid', 'ADMIN', { profile: false }),
  person('no-role@example.invalid', null), person('other-role@example.invalid', 'OTHER')];
const adminPath = '/api/admin/auth/login';
const cafePath = '/api/cafe/auth/login';
const credentialError = { success: false, message: 'Invalid staff credentials', data: { code: 'STAFF_LOGIN_INVALID' } };

async function startApp(t, options = {}) {
  const previousEnv = { JWT_SECRET: process.env.JWT_SECRET, STAFF_JWT_SIGNING_KEY: process.env.STAFF_JWT_SIGNING_KEY };
  const previousApp = require.cache[appPath];
  const previousDb = require.cache[dbPath];
  const queries = [];
  const rows = (...result) => ({ rows: result, rowCount: result.length });
  const staff = (account, role) => account?.account_status === 'ACTIVE' && !account.deleted_at
    && account.user_type === 'STAFF' && account.profile && account.role === role;
  const pool = { connect() { throw new Error('Unexpected transaction in Staff auth fixture'); }, async query(sql, values) {
    queries.push({ sql, values });
    assert.match(sql.trim(), /^SELECT\b/);
    if (options.failure) throw new Error(options.failure);
    if (sql.includes('lower(btrim(u.email))')) {
      assert.match(sql, /JOIN public\.staff_profiles[\s\S]+JOIN public\.roles[\s\S]+r\.name = ANY\(\$2::text\[\]\)[\s\S]+u\.user_type = 'STAFF'[\s\S]+u\.account_status = 'ACTIVE'[\s\S]+u\.deleted_at IS NULL/);
      const account = accounts.find(({ email }) => email === values[0]);
      return values[1].includes(account?.role) && staff(account, account.role) ? rows({ id: account.id, role: account.role, password_hash: account.password_hash }) : rows();
    }
    if (sql.includes('public.revoked_auth_sessions')) return rows({ revoked: false });
    if (sql.includes('public.staff_profiles')) {
      const account = accounts.find(({ id }) => id === values[0]);
      return staff(account, account?.role) ? rows({ id: account.id, user_type: account.user_type, role: account.role, password_hash: account.password_hash }) : rows();
    }
    if (sql.includes('LOWER(email)')) return rows(...accounts.filter(account => account.email === values[0] && !account.deleted_at));
    if (sql.includes('FROM staff_profiles')) return rows({ role: 'ADMIN' });
    assert.fail('Unexpected query');
  } };

  process.env.JWT_SECRET = customerKey;
  const configuredKey = Object.hasOwn(options, 'key') ? options.key : key.toString('base64url');
  if (configuredKey === undefined) delete process.env.STAFF_JWT_SIGNING_KEY;
  else process.env.STAFF_JWT_SIGNING_KEY = configuredKey;
  require.cache[dbPath] = { id: dbPath, filename: dbPath, loaded: true, exports: pool };
  delete require.cache[appPath];
  const app = require(appPath);
  const customerGuard = require('../src/modules/customer-identity/middleware/requireCustomerAuth');
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(async () => {
    await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
    for (const [name, value] of Object.entries(previousEnv)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
    for (const [path, module] of [[appPath, previousApp], [dbPath, previousDb]]) {
      if (module) require.cache[path] = module;
      else delete require.cache[path];
    }
  });
  const base = `http://127.0.0.1:${server.address().port}`;
  function post(path, data, headers = {}) {
    return fetch(base + path, {
      method: 'POST', headers: { 'Content-Type': 'application/json', ...headers },
      body: typeof data === 'string' ? data : JSON.stringify(data),
    });
  }
  return { app, post, queries, customerGuard };
}

async function guard(middleware, app, token) {
  const req = { app, headers: { authorization: 'Bearer ' + token } };
  const res = {
    set() { return this; },
    status(status) { this.code = status; return this; },
    json() { return this; },
  };
  await middleware(req, res, error => { if (error) throw error; });
  return res.code ?? req.user;
}

test('staff login issues minimal dedicated tokens accepted only by their actual portal guard', async t => {
  const { app, post, queries, customerGuard } = await startApp(t);
  for (const [path, account, audience, allowed, denied] of [
    [adminPath, admin, 'fitpod-admin', requireAdminAuth, requireCafeStaffAuth],
    [cafePath, cafe, 'fitpod-cafe', requireCafeStaffAuth, requireAdminAuth],
  ]) {
    const started = Math.floor(Date.now() / 1000);
    const response = await post(path, { email: ` ${account.email.toUpperCase()} `, password });
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    assert.deepEqual(queries.find(({ values }) => values[0] === account.email).values, [account.email, account.role === 'ADMIN' ? ['ADMIN','SUPER_ADMIN','SYSTEM_ADMIN'] : [account.role]]);
    const { success, data } = await response.json();
    assert.equal(success, true);
    assert.deepEqual(Object.keys(data).sort(), ['accessToken', 'expiresIn', 'tokenType', 'user']);
    assert.equal(data.tokenType, 'Bearer');
    assert.equal(data.expiresIn, 900);
    assert.deepEqual(data.user, { id: account.id, userType: 'STAFF', role: account.role });
    const { header, payload } = jwt.verify(data.accessToken, key, { algorithms: ['HS256'], complete: true });
    assert.equal(header.alg, 'HS256');
    assert.ok(Number.isSafeInteger(payload.iat) && payload.iat >= started && payload.iat <= Math.floor(Date.now() / 1000));
    assert.match(payload.jti, /^[a-f0-9-]{36}$/);
    assert.deepEqual(payload, { userId: account.id, userType: 'STAFF', role: account.role, purpose: 'staff-access',
      iat: payload.iat, exp: payload.iat + 900, aud: audience, iss: 'fitpod', sub: account.id, jti: payload.jti,
      ...(account === cafe && { credentialBinding: cafeCredentialBinding(key, payload.jti, hash) }) });
    assert.throws(() => jwt.verify(data.accessToken, customerKey), /invalid signature/);
    assert.deepEqual(await guard(allowed, app, data.accessToken), { ...data.user, userId: account.id });
    assert.equal(await guard(denied, app, data.accessToken), 401);
    assert.equal(await guard(customerGuard, app, data.accessToken), 401);
    const repeated = await post(path, { email: account.email, password });
    assert.equal(repeated.status, 200);
    assert.notEqual(jwt.decode((await repeated.json()).data.accessToken).jti, payload.jti);
  }
  const normalCustomer = jwt.sign({ userId: customer.id, userType: 'CUSTOMER' }, customerKey, { expiresIn: 60 });
  const generalLogin = await post('/api/auth/login', { email: admin.email, password });
  assert.equal(generalLogin.status, 200);
  const legacyStaff = (await generalLogin.json()).data.token;
  assert.equal(jwt.verify(legacyStaff, customerKey).role, 'ADMIN');
  for (const token of [normalCustomer, legacyStaff]) {
    assert.equal(await guard(requireAdminAuth, app, token), 401);
    assert.equal(await guard(requireCafeStaffAuth, app, token), 401);
  }
});

for (const [group, cases] of [
  ['invalid identity and password', [[adminPath, admin.email, 'wrong-password'], [adminPath, 'missing@example.invalid'],
    [adminPath, 'inactive@example.invalid'], [adminPath, 'deleted@example.invalid'], [adminPath, customer.email]]],
  ['portal and profile eligibility', [[adminPath, cafe.email], [cafePath, admin.email], [adminPath, 'no-profile@example.invalid'],
    [adminPath, 'no-role@example.invalid'], [adminPath, 'other-role@example.invalid']]],
]) {
  test('returns one generic credential error for ' + group, async t => {
    const { post } = await startApp(t);
    for (const [path, email, submittedPassword = password] of cases) {
      const response = await post(path, { email, password: submittedPassword });
      assert.equal(response.status, 401);
      assert.equal(response.headers.get('cache-control'), 'no-store');
      assert.deepEqual(await response.json(), credentialError);
    }
  });
}

test('rejects malformed JSON, invalid field types and request-supplied portal settings before a query', async t => {
  const { post, queries } = await startApp(t);
  for (const input of ['{"password": malformed-private-fragment', {}, { email: 'bad-email', password: [] },
    { email: admin.email, password: 'é'.repeat(37) }, { email: cafe.email, password, role: 'ADMIN', audience: 'fitpod-admin' }]) {
    const response = await post(adminPath, input);
    assert.equal(response.status, 400);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    assert.doesNotMatch(await response.text(), /malformed-private-fragment|fitpod-admin/);
  }
  assert.equal(queries.length, 0);
});

test('auth parser rejects oversized and unsupported bodies with no-store headers', async t => {
  const { post, queries } = await startApp(t);
  for (const [data, headers, status] of [
    [{ email: admin.email, password: 'a'.repeat(4096) }, {}, 413],
    ['email=value', { 'Content-Type': 'application/x-www-form-urlencoded' }, 415],
    ['invalid', { 'Content-Encoding': 'gzip' }, 415],
  ]) {
    const response = await post(cafePath, data, headers);
    assert.equal(response.status, status);
    assert.equal(response.headers.get('cache-control'), 'no-store');
  }
  assert.equal(queries.length, 0);
});

for (const [reason, options] of [['absent key', { key: undefined }], ['invalid key', { key: 'bad-key' }],
  ['failed database', { failure: 'private-database-fixture-error' }]]) {
  test('fails closed and sanitizes the response for ' + reason, async t => {
    const { post, queries } = await startApp(t, options);
    const response = await post(adminPath, { email: admin.email, password });
    assert.equal(response.status, 503);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    assert.deepEqual(await response.json(), {
      success: false, message: 'Staff login is temporarily unavailable', data: { code: 'STAFF_LOGIN_UNAVAILABLE' },
    });
    assert.equal(queries.length, options.failure ? 1 : 0);
  });
}

test('both portals share the pre-verification login rate limit', async t => {
  const { post, queries } = await startApp(t);
  for (let index = 0; index < 5; index++) {
    const response = await post(index % 2 ? cafePath : adminPath, {});
    assert.equal(response.status, 400);
    await response.text();
  }
  const response = await post(cafePath, { email: cafe.email, password });
  assert.equal(response.status, 429);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.ok(Number(response.headers.get('retry-after')) > 0);
  assert.equal((await response.json()).data.code, 'STAFF_LOGIN_RATE_LIMITED');
  assert.equal(queries.length, 0);
});

test('login bounds concurrent work across the portals and releases capacity after failures', async () => {
  const login = createStaffLoginService();
  const portal = { role: 'ADMIN', audience: 'fitpod-admin' };
  const { promise, reject } = Promise.withResolvers();
  let reads = 0;
  const config = { signingKey: key, identityRepository: { findStaffCredentials() { reads++; return promise; } } };
  const input = { email: admin.email, password };
  const pending = Promise.allSettled(Array.from({ length: 4 }, () => login(input, portal, config)));
  await assert.rejects(login(input, portal, config), /Staff login unavailable/);
  assert.equal(reads, 4);
  reject(new Error('fixture database failure'));
  assert.ok((await pending).every(result => result.status === 'rejected'));
  const fresh = { ...config, identityRepository: {
    findStaffCredentials: async () => ({ id: admin.id, role: 'ADMIN', password_hash: hash }),
    findEligibleStaff: async () => ({ id: admin.id, user_type: 'STAFF', role: 'ADMIN' }),
  } };
  assert.equal((await login(input, portal, fresh)).user.id, admin.id);
});

test('a role change during credential verification prevents issuance', async () => {
  const login = createStaffLoginService();
  const result = await login({ email: admin.email, password }, { role: 'ADMIN', audience: 'fitpod-admin' }, {
    signingKey: key,
    identityRepository: {
      findStaffCredentials: async () => ({ id: admin.id, role: 'ADMIN', password_hash: hash }),
      findEligibleStaff: async () => ({ id: admin.id, user_type: 'STAFF', role: 'CAFE_STAFF' }),
    },
  });
  assert.equal(result, null);
});

test('request logging contains metadata and omits raw bodies, credential values, headers, and queries', async t => {
  const captured = ['info', 'warn', 'error', 'log'].map(method => t.mock.method(console, method, () => {}));
  const { post } = await startApp(t);
  const response = await post(adminPath + '?q=private-search-fixture', { email: admin.email, password },
    { Authorization: 'Bearer private-header-fixture' });
  assert.equal(response.status, 200);
  const { data: { accessToken } } = await response.json();
  const fallback = await post('/unregistered', { name: 'private-name-fixture', otp: 'private-otp-fixture', amount: 'private-payment-fixture' });
  assert.equal(fallback.status, 404);
  await fallback.text();
  const output = JSON.stringify(captured.flatMap(mock => mock.mock.calls.map(call => call.arguments)));
  assert.match(output, /HTTP request/);
  for (const value of [admin.email, password, accessToken, key.toString('base64url'), 'private-']) {
    assert.ok(!output.includes(value), 'request logger leaked a private value');
  }
});
