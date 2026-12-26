const isolation = require('./trackBIsolation.cjs');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const { test } = require('node:test');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const express = require('express');
const profile = require('../src/modules/customer-identity/services/customerProfile');
const routes = require('../src/modules/customer-identity/routes/profileRoutes');

const authorization = () => `Bearer ${jwt.sign({ userId: 'fixture-customer', userType: 'CUSTOMER' }, process.env.JWT_SECRET, { expiresIn: '5m' })}`;

test('profile validators reject mass assignment, invalid dates and measurements', () => {
  const personal = { name: '  Test Customer  ', phone: '+94771234567', dateOfBirth: '2000-02-29' };
  assert.equal(profile.personal(personal, '2026-12-23').name, 'Test Customer');
  assert.throws(() => profile.personal({ ...personal, email: 'unexpected@example.invalid' }), { statusCode: 400 });
  for (const dateOfBirth of ['2001-02-29', '2050-01-01', '0000-01-01']) {
    assert.throws(() => profile.personal({ ...personal, dateOfBirth }, '2026-12-23'), { statusCode: 400 });
  }
  assert.deepEqual(profile.measurements({ height: 175.44, weight: 72 }), [175.44, 72]);
  for (const height of [0, -10, null, Infinity, 175.444, 1000, '200']) {
    assert.throws(() => profile.measurements({ height, weight: 72 }), { statusCode: 400 });
  }
});

test('profile HTTP requires a customer session, writes only its owner, and keeps credentials out of the response', async () => {
  const sql = [];
  const getRow = { id: 'fixture-customer', name: 'Customer', emailVerificationStatus: 'verified',
    password_hash: null, google: true, account_status: 'ACTIVE' };
  const query = async (statement, args) => {
    sql.push(statement);
    if (/^SELECT u\.id FROM users/.test(statement)) return { rowCount: 1, rows: [{ id: 'fixture-customer' }] };
    if (statement.includes('FROM revoked_auth_sessions')) return { rowCount: 0 };
    if (statement.includes('SET height')) {
      assert.deepEqual(args, ['fixture-customer', 175, 70]);
      return { rows: [{ height: '175.00', weight: '70.00' }] };
    }
    assert.deepEqual(args, ['fixture-customer']);
    return { rows: [getRow] };
  };
  isolation.setFakePool({ query });
  const server = express().use(express.json()).use('/profile', routes).listen(0, '127.0.0.1');
  await once(server, 'listening');
  const { port } = server.address();
  isolation.allowPort(port);
  const request = (path, method = 'GET', data, authenticated = true) => fetch(`http://127.0.0.1:${port}/profile${path}`, {
    method, headers: { 'Content-Type': 'application/json', ...(authenticated && { Authorization: authorization() }) },
    body: data === undefined ? undefined : JSON.stringify(data),
  });
  try {
    assert.equal((await request('', 'GET', undefined, false)).status, 401);
    const response = await request('');
    const user = (await response.json()).data;
    assert.equal(response.headers.get('cache-control'), 'no-store');
    assert.equal(user.emailVerificationStatus, 'verified');
    assert.deepEqual(user.signInMethods, ['Google']);
    assert.equal(user.canChangePassword, false);
    assert.equal(Object.hasOwn(user, 'password_hash'), false);
    assert.equal((await request('', 'PATCH', { id: 'other', name: 'Test Customer', phone: null, dateOfBirth: null })).status, 400);
    assert.equal((await request('', 'PATCH', { name: 'Test Customer', phone: null, email: 'other@example.invalid' })).status, 400);
    assert.deepEqual((await (await request('/measurements', 'PATCH', { height: 175, weight: 70 })).json()).data,
      { height: '175.00', weight: '70.00' });
    assert.equal((await request('/password', 'POST', { currentPassword: 'wrong', newPassword: 'fixture-new-password' })).status, 403);
    assert.equal(sql.filter(text => text.includes('UPDATE')).length, 1);
  } finally {
    isolation.revokePort(port);
    await new Promise(resolve => server.close(resolve));
  }
});

test('password change rechecks ownership and revokes the current JWT in the same transaction', async () => {
  const oldPassword = 'fixture-current-password';
  const newPassword = 'fixture-replacement-password';
  const hash = await bcrypt.hash(oldPassword, 4);
  const calls = [];
  isolation.setFakePool({ query: async () => ({ rows: [{ password_hash: hash }] }),
    connect: async () => ({
      async query(sql, values) {
        calls.push(sql.split(/\s+/)[0]);
        if (sql.startsWith('UPDATE')) {
          assert.equal(values[0], 'fixture-customer');
          assert.equal(values[2], hash);
          assert.equal(await bcrypt.compare(newPassword, values[1]), true);
          return { rowCount: 1 };
        }
        return {};
      },
      release() {},
    }) });
  await assert.rejects(profile.changePassword('fixture-customer', { currentPassword: 'wrong', newPassword }, authorization()),
    { statusCode: 400, message: 'Current password is incorrect.' });
  assert.deepEqual(calls, []);
  await profile.changePassword('fixture-customer', { currentPassword: oldPassword, newPassword }, authorization());
  assert.deepEqual(calls, ['BEGIN', 'UPDATE', 'INSERT', 'COMMIT']);
});

test('personal updates keep the name and profile in one transaction and roll back on invalid phone data', async () => {
  const calls = [];
  let acceptPhone = false;
  let profileExists = true;
  isolation.setFakePool({ connect: async () => ({
    async query(sql, values) {
      calls.push(sql.split(/\s+/)[0]);
      if (sql.startsWith('UPDATE public.users')) assert.deepEqual(values, ['fixture-customer', 'Changed Name']);
      if (sql.startsWith('UPDATE public.customer_profiles')) {
        assert.deepEqual(values, ['fixture-customer', '+94771234567', '2000-02-29']);
        assert.match(sql, /WHERE user_id = \$1/);
        return { rowCount: Number(acceptPhone) };
      }
      if (sql.startsWith('SELECT 1')) return { rowCount: Number(profileExists) };
      if (sql.startsWith('SELECT')) return { rows: [{ id: 'fixture-customer', name: 'Changed Name', google: false }] };
      return { rowCount: 1 };
    },
    release() {},
  }) });
  const body = { name: 'Changed Name', phone: '+94771234567', dateOfBirth: '2000-02-29' };
  await assert.rejects(profile.updatePersonal('fixture-customer', body), { statusCode: 400 });
  assert.deepEqual(calls, ['BEGIN', 'UPDATE', 'UPDATE', 'SELECT', 'ROLLBACK']);
  calls.length = 0;
  profileExists = false;
  await assert.rejects(profile.updatePersonal('fixture-customer', body), { statusCode: 404 });
  assert.deepEqual(calls, ['BEGIN', 'UPDATE', 'UPDATE', 'SELECT', 'ROLLBACK']);
  calls.length = 0;
  acceptPhone = true;
  assert.equal((await profile.updatePersonal('fixture-customer', body)).name, 'Changed Name');
  assert.deepEqual(calls, ['BEGIN', 'UPDATE', 'UPDATE', 'SELECT', 'COMMIT']);
  isolation.setFakePool({ query: async () => ({ rows: [] }) });
  await assert.rejects(profile.updateMeasurements('fixture-customer', { height: 175, weight: 70 }), { statusCode: 404 });
});
