const assert = require('node:assert/strict');
const { createHash, randomBytes } = require('node:crypto');
const { once } = require('node:events');
const { readFile } = require('node:fs/promises');
const { pathToFileURL } = require('node:url');
const test = require('node:test');
const bcrypt = require('bcryptjs');
const express = require('express');
const { pgBin, startFixtureDatabase } = require('./fixtures/staffSessionPostgres');
const { createOperationalStaffRouter } = require('../src/modules/staff/routes/operationalStaffRoutes');
const { createStaffManagementRoutes } = require('../src/modules/staff/routes/staffManagementRoutes');
const { createStaffAuthRouter } = require('../src/modules/staff/routes/staffAuthRoutes');
const { createStaffIdentityRepository } = require('../src/modules/staff/repositories/staffIdentityRepository');
const { passwordIssue, isCompromised } = require('../src/modules/staff/services/operationalStaffPassword');

test('operational Staff setup and change screens mirror the backend password policy', async () => {
  const frontend = await import(pathToFileURL(require.resolve('../../web-app/src/staff/auth/operationalStaffPassword.js')));
  for (const [value, confirmation, accepted] of [
    ['V7%mR2!q', 'V7%mR2!q', true], ['larch meadow train', 'larch meadow train', true],
    ['S7%mx!q', 'S7%mx!q', false], ['V7%mR2!q', 'mismatch', false],
    ['Password123', 'Password123', false], ['Ab1!Ab1!', 'Ab1!Ab1!', false],
    ['a' + '🌲'.repeat(18), 'a' + '🌲'.repeat(18), false],
    ['áéîü🌲🏕️Z', 'áéîü🌲🏕️Z', true],
  ]) {
    assert.equal(passwordIssue(value, confirmation) === null, accepted);
    assert.equal(frontend.passwordIssue(value, confirmation), passwordIssue(value, confirmation));
  }
});

test('breach screening sends a padded prefix request and fails closed', async t => {
  const password = 'disposable screen fixture';
  const hash = createHash('sha1').update(password).digest('hex').toUpperCase();
  const stub = t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(url, 'https://api.pwnedpasswords.com/range/' + hash.slice(0, 5));
    assert.equal(options.headers['Add-Padding'], 'true');
    assert.equal(options.redirect, 'error');
    return new Response(hash.slice(5) + ':2');
  });
  assert.equal(await isCompromised(password), true);
  stub.mock.mockImplementation(async () => new Response(hash.slice(5) + ':0'));
  assert.equal(await isCompromised(password), false);
  stub.mock.mockImplementation(async () => new Response('upstream failure', { status: 503 }));
  await assert.rejects(isCompromised(password));
  stub.mock.mockImplementation(async () => new Response('malformed response'));
  await assert.rejects(isCompromised(password));
});

test('restricted Staff password changes revoke sessions and audit only the actor', { skip: !pgBin, timeout: 60_000 }, async t => {
  const owner = await startFixtureDatabase(t, { initialize: async db => {
    await db.query(await readFile(require.resolve('./fixtures/operationalStaffPassword.sql'), 'utf8'));
  } });
  const restricted = {
    async connect() {
      const db = await owner.connect();
      await db.query('SET ROLE fitpod_staff_runtime');
      return {
        query: db.query.bind(db),
        release: () => { void db.query('RESET ROLE').then(() => db.release(), () => db.release(true)); },
      };
    },
    async query(sql, values) {
      const db = await this.connect();
      try { return await db.query(sql, values); } finally { db.release(); }
    },
  };
  await assert.rejects(restricted.query('SELECT password_hash FROM public.users'), { code: '42501' });

  const oldPassword = randomBytes(16).toString('base64url');
  const legacyHash = await bcrypt.hash(oldPassword, 4);
  const breached = 'disclosed password fixture';
  const unavailable = 'unavailable screening fixture';
  const checkCompromised = async value => {
    if (value === unavailable) throw new Error('Upstream error');
    return value === breached;
  };
  const accounts = {};
  for (const [code, name] of Object.entries({
    CASHIER: 'Cashier', INVENTORY_OPERATOR: 'Inventory Operator', CAFE_STAFF: 'Café Staff', SUPER_ADMIN: 'Super Admin',
  })) {
    const email = code.toLowerCase() + '@staff-fixture.invalid';
    const { rows: [account] } = await owner.query(`WITH account AS (
      INSERT INTO public.users (name,email,password_hash,user_type) VALUES ($1,$2,$3,'STAFF') RETURNING id
    ), role AS (
      INSERT INTO public.roles(code,name,display_name,is_system) VALUES ($4,$4,$1,$4='SUPER_ADMIN') RETURNING id
    ), profile AS (
      INSERT INTO public.staff_profiles(user_id,role_id,employee_code,phone,joined_date)
      SELECT account.id,role.id,$4,'555-0100','2026-03-12' FROM account,role RETURNING id,user_id,role_id
    ), assignment AS (
      INSERT INTO public.staff_roles SELECT id,role_id FROM profile
    )
    SELECT id FROM account`, [name, email, legacyHash, code]);
    accounts[code] = { ...account, email, name };
  }

  const app = express();
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  const base = 'http://localhost:' + server.address().port;
  const origin = base.replace('http:', 'https:');
  const signingKey = randomBytes(32);
  const identityRepository = createStaffIdentityRepository(owner.query.bind(owner));
  app.locals.staffAuthorization = { signingKey, identityRepository, revocationRepository: identityRepository };
  const authorizeWrite = (_req, _res, next) => next();
  const { setup } = createStaffManagementRoutes({ pool: restricted, origin, shared: true, authorizeWrite, checkCompromised });
  app.use('/api/staff', createOperationalStaffRouter({
    pool: restricted, origin, shared: true, checkCompromised, authorizePasswordWrite: authorizeWrite, setup,
  }));
  app.use('/api', createStaffAuthRouter(authorizeWrite, authorizeWrite));

  async function request(path, body, { cookie, headers = {} } = {}) {
    const response = await fetch(base + '/api/' + path, {
      method: body ? 'POST' : 'GET',
      headers: {
        origin, 'X-FitPod-Operational-Staff': 'v1',
        ...(body && { 'Content-Type': 'application/json' }), ...(cookie && { cookie }), ...headers,
      },
      body: body && JSON.stringify(body),
    });
    const setCookie = response.headers.get('set-cookie');
    return {
      status: response.status, setCookie, cookie: setCookie?.split(';', 1)[0],
      ...(response.headers.get('content-type')?.includes('json') && await response.json()),
    };
  }
  const login = (account, password) => request('staff/auth/login', { email: account.email, password });
  const profile = cookie => request('staff/auth/me', null, { cookie });
  const change = (cookie, body, headers) => request('staff/auth/password', body, { cookie, headers });
  const payload = (newPassword, currentPassword = oldPassword) => ({ currentPassword, newPassword, confirmation: newPassword });
  const nextPassword = 'v7!N2j$q';
  const cashier = accounts.CASHIER;
  const supervisor = accounts.SUPER_ADMIN;
  const first = await login(cashier, oldPassword);
  assert.equal(first.status, 200);
  assert.equal((await change(first.cookie, payload(nextPassword, 'incorrect current password'))).message, 'The current password is incorrect.');
  assert.match((await change(first.cookie, { ...payload(nextPassword), confirmation: 'mismatch' })).message, /do not match/);
  assert.equal((await change(first.cookie, payload('password123'))).status, 400);
  assert.equal((await change(first.cookie, payload(oldPassword))).status, 400);
  assert.match((await change(first.cookie, payload(breached))).message, /data breach/);
  assert.equal((await change(first.cookie, payload(unavailable))).status, 503);
  assert.equal((await change(first.cookie, { ...payload(nextPassword), userId: accounts.CAFE_STAFF.id })).status, 400);
  assert.equal((await change(first.cookie, payload(nextPassword), { origin: 'https://unrelated.invalid' })).status, 403);
  const expired = randomBytes(32).toString('base64url');
  await owner.query(`INSERT INTO public.staff_portal_sessions
    VALUES ($1,$2,now()-interval '31 minutes',now()-interval '31 minutes',NULL)`,
  [createHash('sha256').update(expired).digest(), cashier.id]);
  assert.equal((await change('__Host-fitpod-operational-staff=' + expired, payload(nextPassword))).status, 401);
  assert.equal((await change(undefined, payload(nextPassword))).status, 401);
  assert.equal((await change(first.cookie, payload(nextPassword), { authorization: 'Bearer unrelated' })).status, 403);
  assert.equal((await change(first.cookie, payload('password123'))).status, 400);
  assert.equal((await change(first.cookie, payload(nextPassword))).status, 429);
  assert.equal((await profile(first.cookie)).status, 200);
  assert.equal((await login(supervisor, oldPassword)).status, 401);
  assert.equal((await owner.query('SELECT * FROM public.staff_management_audit')).rowCount, 0);

  const code = randomBytes(32).toString('base64url');
  const { rows: [pending] } = await owner.query(`WITH account AS (
    INSERT INTO public.users (name,email,password_hash,user_type)
    VALUES ('Pending fixture','pending@staff-fixture.invalid','!staff-setup-pending','STAFF') RETURNING id
  ), profile AS (
    INSERT INTO public.staff_profiles (user_id) SELECT id FROM account RETURNING user_id
  )
  INSERT INTO public.staff_initial_credentials
  SELECT user_id,$1,now()+interval '1 minute' FROM profile RETURNING user_id`,
  [createHash('sha256').update(code).digest()]);
  const activate = password => request('staff/auth/setup', { code, password, confirmation: password });
  assert.equal((await activate('too few')).status, 400);
  assert.match((await activate(breached)).message, /data breach/);
  assert.equal((await activate(nextPassword)).status, 204);
  assert.equal((await activate(nextPassword)).status, 400);
  const { rows: [activated] } = await owner.query('SELECT password_hash FROM public.users WHERE id=$1', [pending.user_id]);
  assert.equal(await bcrypt.compare(nextPassword, activated.password_hash), true);

  // Give success cases a fresh independent limiter without changing the security settings.
  app.use('/api/verification/staff', createOperationalStaffRouter({
    pool: restricted, origin, shared: true, checkCompromised, authorizePasswordWrite: authorizeWrite,
  }));
  const verifyLogin = (account, password) => request('verification/staff/auth/login', { email: account.email, password });
  const cafeLogin = password => request('cafe/auth/login', { email: accounts.CAFE_STAFF.email, password });
  const legacy = (await cafeLogin(oldPassword)).data.accessToken;
  const legacyProfile = token => request('cafe/auth/me', null, { headers: { authorization: 'Bearer ' + token } });
  assert.equal((await legacyProfile(legacy)).status, 200);
  for (const code of ['CASHIER', 'INVENTORY_OPERATOR', 'CAFE_STAFF']) {
    const account = accounts[code];
    const initial = code === 'CASHIER' ? first : await verifyLogin(account, oldPassword);
    const second = await verifyLogin(account, oldPassword);
    const { data } = await profile(initial.cookie);
    assert.equal(data.id, account.id);
    assert.equal(data.email, account.email);
    assert.equal(data.accountStatus, 'ACTIVE');
    assert.equal(data.joinedDate, '2026-03-12');
    assert.deepEqual(data.roles, [{ code, name: account.name, active: true }]);
    const save = () => request('verification/staff/auth/password', payload(nextPassword), { cookie: initial.cookie });
    const outcomes = code === 'CASHIER' ? await Promise.all([save(), save()]) : [await save()];
    assert.deepEqual(outcomes.map(({ status }) => status).sort(), code === 'CASHIER' ? [204, 401] : [204]);
    assert.match(outcomes.find(({ status }) => status === 204).setCookie, /__Host-fitpod-operational-staff=;/);
    assert.equal((await profile(initial.cookie)).status, 401);
    assert.equal((await profile(second.cookie)).status, 401);
    assert.equal((await verifyLogin(account, oldPassword)).status, 401);
    assert.equal((await verifyLogin(account, nextPassword)).status, 200);
  }
  assert.equal((await legacyProfile(legacy)).status, 401);
  assert.equal((await cafeLogin(oldPassword)).status, 401);
  assert.equal((await legacyProfile((await cafeLogin(nextPassword)).data.accessToken)).status, 200);
  const { rows: audit } = await owner.query('SELECT * FROM public.staff_management_audit');
  assert.deepEqual(new Set(audit.map(row => row.actor_id)), new Set(['CASHIER', 'INVENTORY_OPERATOR', 'CAFE_STAFF'].map(code => accounts[code].id)));
  assert.equal(audit.length, 3);
  for (const row of audit) {
    assert.equal(row.actor_id, row.target_id);
    assert.equal(row.action, 'staff.password_changed');
    assert.equal(row.before_values, null);
    assert.equal(row.after_values, null);
  }
});
