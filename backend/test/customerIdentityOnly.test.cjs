require('./trackBIsolation.cjs');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const jwt = require('jsonwebtoken');
const { guard, createApp } = require('../scripts/customer-identity-only.cjs');
const { createDirectSocialIdentityRepository } = require('../src/modules/customer-identity/repositories/directSocialIdentityRepository');

test('identity composition excludes financial modules and jobs', () => {
  process.env.GOOGLE_WEB_CLIENT_ID = 'test.apps.googleusercontent.com';
  process.env.DIRECT_SOCIAL_AUTH_ENABLED = 'true';
  assert.equal(createApp({}).locals.customerAuthOnly, true);
  assert.equal(Object.keys(require.cache).some(file =>
    /\/modules\/(payments|booking|staff)\/|\/node-cron\/|\/src\/(app|server)\.js/.test(file.replaceAll('\\', '/'))), false);
});

test('only explicit same-origin account operations pass, with fresh customer sessions', () => {
  const now = Math.floor(Date.now()/1000);
  const token = (userType, iat = now) => 'Bearer ' + jwt.sign({ userType, userId: 'fixture', iat },
    process.env.JWT_SECRET, { expiresIn: 90 });
  const run = (method, originalUrl, headers = {}) => {
    const values = { Host: 'localhost:5173', Origin: 'https://localhost:5173',
      Authorization: token('CUSTOMER'), ...headers };
    let status;
    guard(now)({ method, originalUrl, secure: true, get: key => values[key] },
      { set() {}, sendStatus(s) { status = s; }, status(s) { status = s; return this; }, json() {} },
      () => { status = 200; });
    return status;
  };
  for (const path of ['wallet', 'wallet/topups', 'wallet/payhere/notify', 'bookings', 'bookings/payhere/notify',
    'bookings/id/pay-wallet', 'bookings/id/cancel-paid', 'group-bookings', 'refunds', 'admin', 'staff',
    'auth/register', 'auth/google', 'auth/profile/../wallet', 'auth/profile%2F..%2Fwallet']) {
    for (const verb of ['POST', 'GET', 'PATCH', 'PUT', 'DELETE']) assert.equal(run(verb, '/api/' + path), 404);
  }
  for (const Authorization of ['', token('STAFF'), token('CUSTOMER', now-2)]) {
    assert.equal(run('PATCH', '/api/auth/profile', { Authorization }), 401);
  }
  assert.equal(run('PATCH', '/api/auth/profile', { Origin: 'https://example.org' }), 403);
  assert.equal(run('PATCH', '/api/auth/profile'), 200);
  assert.equal(run('POST', '/api/auth/google/web/link'), 200);
  const id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  for (const [verb, path] of [['GET',''],['GET','/sent'],['GET','/received'],['GET','/search?query=Example%20Name'],
    ['POST','/request/'+id],['PUT','/'+id+'/accept'],['PUT','/'+id+'/reject'],
    ['DELETE','/'+id+'/cancel'],['DELETE','/'+id+'/remove']]) {
    assert.equal(run(verb,'/api/friends'+path),200);
    assert.equal(run(verb,'/api/friends'+path,{Authorization:token('STAFF')}),401);
  }
  assert.equal(run('POST','/api/friends/eligibility'),404);
});

test('unmapped Google identities cannot provision a customer or wallet', async () => {
  const sql = [];
  const client = { async query(s) { sql.push(s); }, release() {} };
  const repo = createDirectSocialIdentityRepository({ existingOnly: true, pool: { connect: async () => client },
    canonicalUniquenessVerified: true, recordDirectMapping() {}, isDirectMapping() {} });
  await assert.rejects(repo.withIdentityTransaction({ provider: 'GOOGLE', subject: 'test' }, null,
    tx => tx.provisionDirectCustomer({})), /New social accounts/);
  assert.equal(sql.at(-1), 'ROLLBACK');
  assert.ok(sql.every(s => !/INSERT|UPDATE|wallet/i.test(s)));
});
