const test = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const { randomBytes, randomUUID, createHash } = require('node:crypto');
const { readFile } = require('node:fs/promises');
const http = require('node:http');
const express = require('express');
const jwt = require('jsonwebtoken');
const { pgBin } = require('./fixtures/staffSessionPostgres');
const { startOperationalStaffFixture } = require('./fixtures/operationalStaffFixture');
const { createStaffAuthorizationConfig } = require('../src/modules/staff/config/staffAuthorizationConfig');
const { createCustomerManagementRoutes } = require('../src/modules/staff/routes/customerManagementRoutes');

test('Admin customer management on disposable PostgreSQL', { skip: !pgBin }, async (t) => {
  const { pool, ids, emails, password } = await startOperationalStaffFixture(t, { management: true });
  const sql = pool.query.bind(pool);
  await sql(await readFile(__dirname + '/../database/proposals/customer_password_recovery.sql', 'utf8'));
  await sql(`ALTER TABLE users ADD COLUMN email_verification_status text;
 CREATE TABLE user_auth_providers(id uuid DEFAULT gen_random_uuid(),user_id uuid,provider text,provider_user_id text,direct_issuer text);
 UPDATE users SET name='Maya Perera',customer_password_confirmed=true,email_verification_status='verified' WHERE user_type='CUSTOMER';
 INSERT INTO users(name,email,password_hash,user_type,account_status,deleted_at)
 SELECT n,nr||'@example.invalid',CASE WHEN nr=3 THEN 'unavailable' ELSE password_hash END,'CUSTOMER',s,
 CASE WHEN nr=4 THEN now() END FROM users CROSS JOIN
 (VALUES(1,'Nadia Silva','ACTIVE'),(2,'Arun Fernando','SUSPENDED'),(3,'Leah Thomas','DEACTIVATED'),(4,'Deleted','ACTIVE')) v(nr,n,s)
 WHERE user_type='CUSTOMER';
 INSERT INTO customer_profiles(user_id,phone,date_of_birth) SELECT id,'0000000000','1998-02-17' FROM users WHERE user_type='CUSTOMER';
 INSERT INTO user_auth_providers(user_id,provider,provider_user_id,direct_issuer)
 SELECT id,'GOOGLE',id::text,'https://accounts.google.com' FROM users WHERE name IN ('Maya Perera','Nadia Silva');`);
  const historyTables = [
    'wallets',
    'wallet_transactions',
    'bookings',
    'booking_participants',
    'payments',
    'refunds',
    'cafe_orders',
    'friendships',
  ];
  for (const table of historyTables)
    await sql(
      'CREATE TABLE ' + table + " AS SELECT id AS user_id,42 AS marker FROM users WHERE user_type='CUSTOMER'",
    );
  async function snapshot() {
    return Promise.all(
      [...historyTables, 'customer_profiles', 'user_auth_providers'].map(
        async (table) => (await sql('SELECT * FROM ' + table + ' ORDER BY user_id')).rows,
      ),
    );
  }
  const original = await snapshot();
  // Only the verified fixture pool may reach the existing customer services.
  const dbPath = require.resolve('../src/shared/db/db');
  require.cache[dbPath] = { loaded: true, exports: pool };
  process.env.JWT_SECRET = randomBytes(32).toString('hex');
  const { login } = require('../src/modules/customer-identity/services/authService');
  const { createRecovery } = require('../src/modules/customer-identity/services/passwordRecovery');
  const { createDirectSocialLogin } = require('../src/modules/customer-identity/services/directSocialLogin');
  const {
    createDirectSocialIdentityRepository,
  } = require('../src/modules/customer-identity/repositories/directSocialIdentityRepository');
  const google = createDirectSocialLogin({
    verifier: {
      verifyGoogle: () => ({
        verified: true,
        provider: 'GOOGLE',
        subject: ids.customer,
        issuer: 'https://accounts.google.com',
      }),
    },
    replayGuard: { canVerify: () => true, consume: () => true },
    repository: createDirectSocialIdentityRepository({
      pool,
      existingOnly: true,
      isDirectMapping: async (client, mapping, identity) =>
        (
          await client.query('SELECT 1 FROM user_auth_providers WHERE id=$1 AND direct_issuer=$2', [
            mapping.id,
            identity.issuer,
          ])
        ).rowCount === 1,
    }),
  });
  const app = express();
  const auth = (app.locals.staffAuthorization = createStaffAuthorizationConfig(pool, {
    STAFF_JWT_SIGNING_KEY: randomBytes(32).toString('base64url'),
  }));
  const origin = 'https://admin.test';
  const env = {
    FITPOD_SHARED_STAFF_ADMIN_ORIGIN: origin,
    FITPOD_CUSTOMER_ADMIN_READ: ids.admin,
    FITPOD_CUSTOMER_ADMIN_WRITE: ids.admin,
  };
  app.use('/api/admin/users', createCustomerManagementRoutes(pool, env));
  app.use('/readonly', createCustomerManagementRoutes(pool, { ...env, FITPOD_CUSTOMER_ADMIN_WRITE: '' }));
  app.get('/customer', require('../src/modules/customer-identity/middleware/customerAuth'), (_req, res) =>
    res.json({}),
  );
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  function sign(userId = ids.admin, role = 'ADMIN', expiresIn = 600) {
    return jwt.sign({ userId, userType: 'STAFF', role, purpose: 'staff-access' }, auth.signingKey, {
      audience: 'fitpod-admin',
      issuer: 'fitpod',
      jwtid: randomUUID(),
      expiresIn,
    });
  }
  const token = sign();
  const root = '/api/admin/users';
  function request(path, { body, bearer = token, base = root, from = origin } = {}) {
    return new Promise((resolve, reject) => {
      const req = http.request(
        {
          hostname: '127.0.0.1',
          port: server.address().port,
          path: base + path,
          method: body ? 'PATCH' : 'GET',
          headers: {
            host: 'admin.test',
            origin: from,
            'content-type': 'application/json',
            ...(bearer && { authorization: 'Bearer ' + bearer }),
          },
        },
        (res) => {
          let data = '';
          res.on('data', (chunk) => (data += chunk));
          res.on('end', () => resolve({ status: res.statusCode, json: JSON.parse(data) }));
        },
      );
      req.on('error', reject);
      req.end(body ? JSON.stringify(body) : undefined);
    });
  }
  const get = async (path) => {
    const r = await request(path);
    assert.equal(r.status, 200);
    assert.doesNotMatch(
      JSON.stringify(r.json),
      /password_hash|session_version|provider_id|token_hash|[$]2[aby][$]/i,
    );
    return r.json.data;
  };
  const id = '/' + ids.customer;
  const credentials = { email: emails.customer, password, customerOnly: true };
  const old = (await login(credentials)).token;
  const oldGoogle = (await google('GOOGLE', { idToken: 'fixture' })).token;
  let link;
  const recovery = createRecovery(pool, (_email, value) => {
    link = value;
  });
  assert.equal(await recovery.request(emails.customer), 'accepted');
  const reset = () => recovery.reset({ token: link, password, confirmPassword: password });
  const access = (bearer) => request('', { base: '/customer', bearer }).then((r) => r.status);
  assert.equal(await access(old), 200);
  assert.equal(await access(oldGoogle), 200);
  const revoked = sign();
  await auth.revocationRepository.revoke({
    tokenHash: createHash('sha256').update(revoked).digest('hex'),
    expiresAt: Math.floor(Date.now() / 1000) + 900,
  });
  for (const bearer of [null, old, revoked, sign(ids.admin, 'ADMIN', -1), sign(ids.reader, 'CAFE_STAFF')])
    assert.equal((await request('', { bearer })).status, 401);
  assert.equal((await request('', { bearer: sign(ids.reader) })).status, 403);
  assert.deepEqual(await get('/stats'), { total: 4, active: 2, suspended: 1, deactivated: 1 });
  for (const method of ['google', 'password', 'both', 'unknown'])
    assert.equal((await get('?method=' + method)).total, 1);
  for (const search of ['maya perera', emails.customer, ids.customer])
    assert.equal((await get('?search=' + encodeURIComponent(search))).items[0].id, ids.customer);
  assert.equal((await get('?search=%27%20OR%201%3D1--')).total, 0);
  assert.equal(
    (await get('?status=ACTIVE&type=CUSTOMER&sort=name&direction=asc&limit=1&page=2')).items[0].name,
    'Nadia Silva',
  );
  for (const path of [
    '/bad',
    '?limit=101',
    '?page=-1',
    '?sort=1%3BDELETE',
    '?type=STAFF',
    '?method=other',
    '?search=a&search=b',
  ])
    assert.equal((await request(path)).status, 400);
  const first = await get(id);
  assert.equal(first.verification, 'verified');
  const body = { version: first.version, status: 'SUSPENDED', reason: 'Security review' };
  const patch = (body, path = id, options = {}) =>
    request(path + '/status', { body, ...options }).then((r) => r.status);
  assert.equal(await patch(body, id, { base: '/readonly' }), 403);
  assert.equal(await patch(body, id, { from: 'https://other.invalid' }), 403);
  for (const staff of [ids.admin, ids.reader]) assert.equal(await patch(body, '/' + staff), 404);
  assert.equal(await patch({ ...body, actor: ids.reader }), 400);
  assert.equal(await patch({ ...body, reason: '' }), 400);
  assert.equal(await patch({ version: first.version, status: 'ACTIVE' }), 409);
  if (process.env.FITPOD_USER_BROWSER === '1')
    await (await import('../../web-app/tests/customerManagement.browser.mjs')).exercise({ request, token });
  await sql('ALTER TABLE staff_management_audit ADD CONSTRAINT fail_audit CHECK (false) NOT VALID');
  assert.equal(await patch(body), 500);
  assert.equal(await access(old), 200);
  assert.equal((await get(id)).version, first.version);
  await sql('ALTER TABLE staff_management_audit DROP CONSTRAINT fail_audit');
  assert.deepEqual((await Promise.all([patch(body), patch(body)])).sort(), [200, 409]);
  async function blocked(bearer) {
    assert.equal(await access(bearer), 403);
    await assert.rejects(login(credentials), { statusCode: 403 });
    await createRecovery(pool, () => assert.fail('Recovery attempted')).request(emails.customer);
    await assert.rejects(google('GOOGLE', { idToken: 'fixture' }), { code: 'ACCOUNT_INACTIVE' });
  }
  await blocked(old);
  assert.equal(await reset(), false);
  const activate = async () => patch({ version: (await get(id)).version, status: 'ACTIVE' });
  assert.equal(await activate(), 200);
  assert.equal(await reset(), false);
  assert.equal(await access(old), 401);
  assert.equal(await access(oldGoogle), 401);
  assert.equal(await access((await google('GOOGLE', { idToken: 'fixture' })).token), 200);
  const fresh = (await login(credentials)).token;
  assert.equal(await access(fresh), 200);
  assert.equal(await patch(body), 409);
  assert.equal(await patch({ ...body, version: (await get(id)).version, status: 'DEACTIVATED' }), 200);
  await blocked(fresh);
  assert.equal(await activate(), 409);
  const logs = await get(id + '/audit-logs');
  assert.equal(logs.length, 3);
  assert.equal(logs[0].actor_id, ids.admin);
  assert.equal(logs[0].reason, body.reason);
  assert.equal(logs[0].previous, 'ACTIVE');
  assert.equal(logs[0].status, 'DEACTIVATED');
  assert.deepEqual(await snapshot(), original);
});
