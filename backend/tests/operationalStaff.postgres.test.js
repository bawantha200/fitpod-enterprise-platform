const assert = require('node:assert/strict');
const { once } = require('node:events');
const test = require('node:test');
const express = require('express');
const { pgBin } = require('./fixtures/staffSessionPostgres');
const { startOperationalStaffFixture } = require('./fixtures/operationalStaffFixture');
const { createOperationalStaffRouter } = require('../src/modules/staff/routes/operationalStaffRoutes');

test('isolated Staff HTTP sessions, RBAC and audited availability', { skip: !pgBin }, async t => {
  const fixture = await startOperationalStaffFixture(t);
  const { pool, emails, ids, password } = fixture;
  const app = express();
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  const origin = 'http://localhost:' + server.address().port;
  app.use('/api/staff', createOperationalStaffRouter({ pool, origin }));

  const request = async (path, { method = 'GET', body, cookie, headers = {} } = {}) => {
    const response = await fetch(origin + '/api/staff' + path, { method, headers: {
      'X-FitPod-Operational-Staff': 'v1', origin, ...(body && { 'Content-Type': 'application/json' }),
      ...(cookie && { cookie }), ...headers,
    }, body: body ? JSON.stringify(body) : undefined });
    const result = response.status === 204 || !response.headers.get('content-type')?.includes('json') ? {} : await response.json();
    const setCookie = response.headers.get('set-cookie');
    return { status: response.status, data: result.data, cookie: setCookie?.split(';', 1)[0], setCookie };
  };
  const signIn = (name, secret = password) => request('/auth/login', { method: 'POST', body: { email: emails[name], password: secret } });

  assert.equal((await signIn('reader', 'wrong password')).status, 401);
  assert.equal((await signIn('inactive')).status, 401);
  assert.equal((await signIn('customer')).status, 401);
  assert.equal((await signIn('admin')).status, 401);
  assert.equal((await request('/auth/me', { headers: { authorization: 'Bearer unrelated-fixture' } })).status, 403);
  assert.equal((await request('/auth/me', { headers: { cookie: '__Host-fitpod-admin=unrelated-fixture' } })).status, 401);
  const reader = await signIn('reader');
  assert.equal(reader.status, 200);
  assert.match(reader.setCookie, /HttpOnly/);
  assert.match(reader.setCookie, /Secure/);
  assert.match(reader.setCookie, /SameSite=Strict/);
  assert.deepEqual(reader.data.permissions, ['cafe.categories.read','cafe.menu.read']);
  const editor = await signIn('editor');
  assert.equal((await request('/auth/me', { cookie: editor.cookie, headers: { origin: 'https://unrelated.invalid' } })).status, 403);
  const combined = await signIn('combined');
  const empty = await signIn('empty');
  assert.deepEqual(empty.data.permissions, []);
  assert.deepEqual(combined.data.permissions, ['cafe.categories.read','cafe.menu.read','cafe.menu.set_availability','inventory.movements.read','inventory.stock.read']);
  assert.equal((await request('/cafe/menu', { cookie: empty.cookie })).status, 403);
  assert.equal((await request('/cafe/categories', { cookie: reader.cookie })).data[0].name, 'Drinks');
  const [item] = (await request('/cafe/menu', { cookie: reader.cookie })).data;
  assert.equal(item.name, 'Fixture smoothie');
  assert.equal((await request('/cafe/menu', { method: 'POST', cookie: editor.cookie, body: { name: 'Unapproved new item' } })).status, 404);
  const availability = (cookie, payload) => request('/cafe/menu/' + item.id + '/availability', { method: 'PATCH', body: payload, cookie });
  const change = { isAvailable: false, version: item.version };
  assert.equal((await availability(reader.cookie, change)).status, 403);
  for (const extra of [{ sellingPrice: 1 }, { categoryId: item.id }, { name: 'changed' }]) {
    assert.equal((await availability(editor.cookie, { ...change, ...extra })).status, 400);
  }
  assert.deepEqual((await Promise.all([availability(editor.cookie, change), availability(editor.cookie, change)]))
    .map(result => result.status).sort(), [200, 409]);
  const [updated] = (await request('/cafe/menu', { cookie: reader.cookie })).data;
  assert.equal(updated.isAvailable, false);
  const { listPublicMenu } = require('../src/modules/cafe/repositories/cafePublicMenuRepository');
  assert.equal((await listPublicMenu(pool)).items.length, 0);
  assert.equal((await availability(editor.cookie, { isAvailable: true, version: updated.version })).status, 200);
  assert.equal((await listPublicMenu(pool)).items.length, 1);
  const { rows: [audit] } = await pool.query(`SELECT count(*)::int AS changes, bool_and(actor_user_id = $1) AS correct_actor
    FROM public.staff_menu_availability_audit`, [ids.editor]);
  assert.deepEqual(audit, { changes: 2, correct_actor: true });
  const { rows: [stock] } = await pool.query('SELECT quantity FROM public.fixture_raw_materials');
  assert.equal(stock.quantity, '20');
  await assert.rejects(fixture.rollback);

  await pool.query("UPDATE public.permissions SET is_active=false,deactivated_at=now() WHERE code='cafe.menu.set_availability'");
  assert.equal((await availability(editor.cookie, change)).status, 403);
  assert.equal((await request('/auth/me', { cookie: editor.cookie })).data.permissions.includes('cafe.menu.set_availability'), false);

  const check = (cookie, op, method = 'GET') => request('/auth/' + op, { cookie, method });
  const before = (await check(reader.cookie, 'me')).data;
  assert.equal(Date.parse(before.absoluteExpiresAt) - Date.parse(before.expiresAt), 11.5 * 60 * 60_000);
  assert.equal((await check(reader.cookie, 'refresh', 'POST')).data.expiresAt, before.expiresAt);
  await pool.query("UPDATE public.staff_portal_sessions SET last_activity_at=created_at WHERE user_id=$1", [ids.reader]);
  const continued = await check(reader.cookie, 'activity', 'POST');
  assert.equal(continued.status, 200);
  assert.equal(continued.data.absoluteExpiresAt, before.absoluteExpiresAt);
  assert.ok(Date.parse(continued.data.expiresAt) > Date.parse(before.expiresAt));
  await pool.query(`UPDATE public.staff_portal_sessions SET created_at=now()-interval '30 minutes',
    last_activity_at=now()-interval '30 minutes' WHERE user_id=$1`, [ids.reader]);
  assert.equal((await check(reader.cookie, 'activity', 'POST')).status, 401);
  await pool.query(`UPDATE public.staff_portal_sessions SET created_at=now()-interval '11 hours 59 minutes',
    last_activity_at=now()-interval '1 minute' WHERE user_id=$1`, [ids.editor]);
  const capped = await check(editor.cookie, 'activity', 'POST');
  assert.equal(capped.status, 200);
  assert.equal(capped.data.expiresAt, capped.data.absoluteExpiresAt);
  await pool.query(`UPDATE public.staff_portal_sessions SET created_at=now()-interval '12 hours',
    last_activity_at=now()-interval '1 second' WHERE user_id=$1`, [ids.editor]);
  assert.equal((await check(editor.cookie, 'refresh', 'POST')).status, 401);
  assert.equal((await check(editor.cookie, 'activity', 'POST')).status, 401);
  await pool.query("UPDATE public.users SET account_status='SUSPENDED' WHERE id=$1", [ids.combined]);
  assert.equal((await check(combined.cookie, 'me')).status, 401);
  await pool.query("UPDATE public.users SET account_status='ACTIVE' WHERE id=$1", [ids.combined]);
  assert.equal((await check(combined.cookie, 'me')).status, 401);
  await pool.query("UPDATE public.users SET account_status='DEACTIVATED' WHERE id=$1", [ids.empty]);
  assert.equal((await check(empty.cookie, 'refresh', 'POST')).status, 401);
  const last = await signIn('combined');
  const otherProfile = await signIn('combined');
  assert.notEqual(last.cookie, otherProfile.cookie);
  assert.equal((await check(last.cookie, 'logout', 'POST')).status, 204);
  assert.equal((await check(last.cookie, 'me')).status, 401);
  assert.equal((await check(otherProfile.cookie, 'me')).status, 200);
});
