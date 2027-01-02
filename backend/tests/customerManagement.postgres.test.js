const test = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const { randomBytes, randomUUID, createHash } = require('node:crypto');
const { readFile } = require('node:fs/promises');
const http = require('node:http');
const express = require('express');
const { Pool } = require('pg');
const jwt = require('jsonwebtoken');
const { pgBin, startFixtureDatabase } = require('./fixtures/staffSessionPostgres');
const { executeSharedStaffFile, manifest } = require('../scripts/shared-staff-migration.cjs');
const { createStaffAuthorizationConfig } = require('../src/modules/staff/config/staffAuthorizationConfig');
const { createCustomerManagementRoutes } = require('../src/modules/staff/routes/customerManagementRoutes');

const read = file => readFile(__dirname + '/' + file, 'utf8');

async function startCustomerManagementFixture(t) {
  const password = randomBytes(16).toString('base64url');
  const hash = await require('bcryptjs').hash(password, 4);
  const emails = { admin: 'admin@staff-fixture.invalid', reader: 'reader@staff-fixture.invalid',
    customer: 'customer@staff-fixture.invalid' };
  const ids = {};
  const pool = await startFixtureDatabase(t, { initialize: async db => {
    await db.query(await read('fixtures/rbacLegacyIdentity.sql'));
    for (const file of ['20261206_create_revoked_auth_sessions', '20261212_create_staff_session_tables']) {
      await db.query(await read('../database/migrations/' + file + '.sql'));
    }
    await db.query("INSERT INTO public.roles (name) VALUES ('ADMIN'), ('CAFE_STAFF')");
    for (const [type, email] of Object.entries(emails)) {
      const customer = type === 'customer';
      const { rows: [user] } = await db.query(
        'INSERT INTO public.users (name,email,password_hash,user_type) VALUES ($1,$2,$3,$4) RETURNING id',
        [type, email, hash, customer ? 'CUSTOMER' : 'STAFF'],
      );
      ids[type] = user.id;
      if (customer) {
        await db.query('INSERT INTO public.customer_profiles (user_id) VALUES ($1)', [user.id]);
      } else {
        await db.query(`INSERT INTO public.staff_profiles (user_id,role_id,employee_code)
          SELECT $1,id,$2 FROM public.roles WHERE name=$3`, [user.id, type, type === 'admin' ? 'ADMIN' : 'CAFE_STAFF']);
      }
    }
    await db.query(await read('../database/migrations/20261216_expand_staff_rbac.sql'));
    await db.query(await read('fixtures/sharedStaffBusinessBaseline.sql'));
    await db.query('CREATE ROLE fitpod_staff_runtime NOLOGIN');
    const client = await db.connect();
    try {
      for (const step of ['portal', 'management']) {
        await executeSharedStaffFile(client, step, { target: 'disposable', checksum: manifest[step].sha256 });
      }
      await client.query("SELECT set_config('fitpod.admin_super_ids',$1,false)", ['{' + ids.admin + '}']);
      await client.query(await read('../database/migrations/20261229_admin_rbac.sql'));
    } finally {
      await client.query('ROLLBACK').catch(() => {});
      await client.query('RESET fitpod.admin_super_ids');
      client.release();
    }
  } });
  return { pool, ids, emails, password };
}

test('Admin customer management on disposable PostgreSQL', { skip: !pgBin }, async (t) => {
  let runtime;
  t.after(() => runtime?.end());
  const { pool, ids, emails, password } = await startCustomerManagementFixture(t);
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
 INSERT INTO customer_profiles(user_id,phone,date_of_birth) SELECT id,'0000000000','1998-02-17' FROM users WHERE user_type='CUSTOMER'
 ON CONFLICT (user_id) DO UPDATE SET phone=excluded.phone,date_of_birth=excluded.date_of_birth;
 INSERT INTO user_auth_providers(user_id,provider,provider_user_id,direct_issuer)
 SELECT id,'GOOGLE',id::text,'https://accounts.google.com' FROM users WHERE name IN ('Maya Perera','Nadia Silva');`);
  const runtimePassword = randomUUID();
  await sql(`CREATE ROLE fitpod_shared_runtime LOGIN PASSWORD '${runtimePassword}';
    GRANT SELECT (id,name,email,user_type,account_status,created_at,updated_at,deleted_at,email_verification_status,password_hash),
      UPDATE (account_status,updated_at) ON public.users TO fitpod_shared_runtime;
    GRANT SELECT (user_id,provider) ON public.user_auth_providers TO fitpod_shared_runtime;
    GRANT SELECT (user_id,phone,date_of_birth) ON public.customer_profiles TO fitpod_shared_runtime;
    GRANT SELECT (id,name,code,is_active,is_system), UPDATE (name) ON public.roles TO fitpod_shared_runtime;
    GRANT SELECT (id,user_id,role_id,admin_auth_version), UPDATE (phone) ON public.staff_profiles TO fitpod_shared_runtime;
    GRANT SELECT (role_id,permission_id) ON public.role_permissions TO fitpod_shared_runtime;
    GRANT SELECT (id,code,is_active,is_operationally_assignable,module) ON public.permissions TO fitpod_shared_runtime;
    GRANT SELECT (token_hash,expires_at) ON public.revoked_auth_sessions TO fitpod_shared_runtime;
    GRANT SELECT (staff_profile_id,role_id) ON public.staff_roles TO fitpod_shared_runtime;
    GRANT INSERT (actor_id,target_id,action,before_values,after_values,correlation_id)
      ON public.staff_management_audit TO fitpod_shared_runtime`);
  const migration = suffix => readFile(__dirname + '/../database/proposals/20261231_integration_customer_management' + suffix + '.sql', 'utf8');
  await sql(await migration(''));
  runtime = new Pool({ ...pool.options, user: 'fitpod_shared_runtime', password: runtimePassword });
  await assert.rejects(runtime.query('SELECT * FROM public.staff_management_audit'), { code: '42501' });
  await assert.rejects(runtime.query('UPDATE public.staff_management_admin_guard SET generation=generation+1'), { code: '42501' });
  await assert.rejects(runtime.query('DELETE FROM public.customer_password_resets WHERE false'), { code: '42501' });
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
      'CREATE TABLE IF NOT EXISTS ' + table + " AS SELECT id AS user_id,42 AS marker FROM users WHERE user_type='CUSTOMER'",
    );
  async function snapshot() {
    return Promise.all(
      [...historyTables, 'customer_profiles', 'user_auth_providers'].map(
        async (table) => (await sql('SELECT * FROM ' + table + ' AS row ORDER BY to_jsonb(row)::text')).rows,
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
  const auth = (app.locals.staffAuthorization = createStaffAuthorizationConfig(runtime, {
    STAFF_JWT_SIGNING_KEY: randomBytes(32).toString('base64url'),
  }));
  const origin = 'https://admin.test';
  const env = {
    ADMIN_SESSION_ORIGIN: origin,
    FITPOD_CUSTOMER_ADMIN_WRITE: ids.admin,
  };
  app.use('/api/admin/users', createCustomerManagementRoutes(runtime, env));
  app.use('/readonly', createCustomerManagementRoutes(runtime, { ...env, FITPOD_CUSTOMER_ADMIN_WRITE: '' }));
  let adminDelivery;
  const sendRecovery = async (address, token) => { adminDelivery = { address, token }; };
  app.use('/reset-enabled', createCustomerManagementRoutes(runtime, env, { sendRecovery }));
  app.use('/reset-readonly', createCustomerManagementRoutes(runtime, { ...env, FITPOD_CUSTOMER_ADMIN_WRITE: '' }, { sendRecovery }));
  app.get('/customer', require('../src/modules/customer-identity/middleware/customerAuth'), (_req, res) =>
    res.json({}),
  );
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  const { rows: [{ admin_auth_version: authVersion }] } = await sql(
    'SELECT admin_auth_version FROM public.staff_profiles WHERE user_id=$1', [ids.admin],
  );
  function sign(userId = ids.admin, role = 'SUPER_ADMIN', expiresIn = 600) {
    return jwt.sign({ userId, userType: 'STAFF', role, purpose: 'staff-access', authVersion }, auth.signingKey, {
      audience: 'fitpod-admin',
      issuer: 'fitpod',
      jwtid: randomUUID(),
      expiresIn,
    });
  }
  const token = sign();
  const root = '/api/admin/users';
  function request(path, { body, bearer = token, base = root, from = origin, method = body ? 'PATCH' : 'GET' } = {}) {
    return new Promise((resolve, reject) => {
      const req = http.request(
        {
          hostname: '127.0.0.1',
          port: server.address().port,
          path: base + path,
          method,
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
  await createStaffAuthorizationConfig(pool, { STAFF_JWT_SIGNING_KEY: auth.signingKey.toString('base64url') }).revocationRepository.revoke({
    tokenHash: createHash('sha256').update(revoked).digest('hex'),
    expiresAt: Math.floor(Date.now() / 1000) + 900,
  });
  for (const bearer of [null, old, revoked, sign(ids.admin, 'SUPER_ADMIN', -1), sign(ids.reader, 'CAFE_STAFF')])
    assert.equal((await request('', { bearer })).status, 401);
  assert.equal((await request('', { bearer: sign(ids.reader) })).status, 403);
  assert.equal((await request('', { bearer: sign(ids.admin, 'ADMIN') })).status, 403);
  assert.deepEqual(await get('/stats'), { total: 4, active: 2, suspended: 1, deactivated: 1 });
  assert.equal((await request('', { base: '/readonly' })).status, 200);
  assert.equal((await request('', { from: 'https://other.invalid' })).status, 403);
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
  const { rows: [statusBeforeRollback] } = await sql('SELECT account_status,customer_session_version FROM public.users WHERE id=$1', [ids.customer]);
  assert.ok(statusBeforeRollback.customer_session_version);
  await sql(await migration('_rollback'));
  await assert.rejects(runtime.query('UPDATE public.users SET customer_session_version=gen_random_uuid() WHERE false'), { code: '42501' });
  const { rows: [statusAfterRollback] } = await sql('SELECT account_status,customer_session_version FROM public.users WHERE id=$1', [ids.customer]);
  assert.deepEqual(statusAfterRollback, statusBeforeRollback);
  await sql(await migration(''));
  assert.deepEqual(await get(id + '/audit-logs'), logs);

  // Qualify the new scoped API against the restricted runtime. The earlier
  // Customer Management assertions stay independent of this new scenario.
  const resetMigration = suffix => readFile(__dirname + '/../database/proposals/20270101_super_admin_customer_password_reset' + suffix + '.sql', 'utf8');
  const { rows: [subject] } = await sql(`INSERT INTO public.users(name,email,password_hash,user_type,account_status,
      customer_password_confirmed,email_verification_status)
      SELECT 'Reset fixture','reset@staff-fixture.invalid',password_hash,'CUSTOMER','ACTIVE',true,'verified'
      FROM public.users WHERE id=$1 RETURNING id,email`,[ids.customer]);
  await sql('INSERT INTO public.customer_profiles(user_id) VALUES ($1)',[subject.id]);
  const resetPath = '/' + subject.id;
  const base = '/reset-enabled';
  const before = (await request(resetPath,{base})).json.data;
  assert.equal(before.canResetPassword,false);
  await sql(await resetMigration(''));
  await assert.rejects(runtime.query('SELECT * FROM public.customer_password_resets'),{code:'42501'});
  await assert.rejects(runtime.query('DELETE FROM public.customer_password_resets WHERE false'),{code:'42501'});
  await assert.rejects(runtime.query('SELECT * FROM public.fitpod_customer_recovery_issue($1,$2,$3,$4,$5,$6)',
    [subject.email,subject.id,ids.reader,before.version,'Credential recovery','a'.repeat(64)]),{code:'42501'});
  const available = (await request(resetPath,{base})).json.data;
  assert.equal(available.canResetPassword,true);
  const input = {version:available.version,reason:'Credential recovery'};
  const resetRequest = (body=input,options={}) => request(resetPath+'/password-reset',{base,body,method:'POST',...options});
  assert.equal((await resetRequest(input,{base:'/reset-readonly'})).status,403);
  assert.equal((await resetRequest(input,{bearer:null})).status,401);
  assert.equal((await resetRequest(input,{bearer:sign(ids.reader)})).status,403);
  assert.equal((await resetRequest(input,{from:'https://other.invalid'})).status,403);
  assert.equal((await resetRequest({...input,email:'elsewhere@staff-fixture.invalid'})).status,400);
  assert.equal((await resetRequest({...input,version:'stale'})).status,409);
  const oldCustomer = (await login({email:subject.email,password,customerOnly:true})).token;
  const response = await resetRequest();
  assert.equal(response.status,200);
  assert.deepEqual(response.json.data,{status:'ACCEPTED'});
  assert.equal(adminDelivery.address,subject.email);
  assert.ok(!JSON.stringify(response.json).includes(adminDelivery.token));
  assert.equal(await access(oldCustomer),200);
  assert.equal((await resetRequest()).status,429);
  const resetLogs = (await request(resetPath+'/audit-logs',{base})).json.data;
  assert.equal(resetLogs[0].action,'customer.password_reset_requested');
  assert.equal(resetLogs[0].actor_id,ids.admin);
  assert.ok(!JSON.stringify(resetLogs).includes(adminDelivery.token));
  const { createScopedRecovery } = require('../src/modules/customer-identity/services/scopedPasswordRecovery');
  const scoped = createScopedRecovery(runtime,sendRecovery);
  const chosen = randomBytes(16).toString('base64url');
  const payload = { token:adminDelivery.token,password:chosen,confirmPassword:chosen };
  assert.deepEqual((await Promise.all([scoped.reset(payload),scoped.reset(payload)])).sort(),[false,true]);
  assert.equal(await access(oldCustomer),401);
  assert.ok((await login({email:subject.email,password:chosen,customerOnly:true})).token);
  assert.equal(await scoped.reset(payload),false);
  await sql(await resetMigration('.rollback'));
  assert.equal((await request(resetPath,{base})).json.data.canResetPassword,false);
  assert.deepEqual((await request(resetPath+'/audit-logs',{base})).json.data,resetLogs);
  await sql(await resetMigration(''));
  assert.equal((await request(resetPath,{base})).json.data.canResetPassword,true);
});
