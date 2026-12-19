const assert = require('node:assert/strict');
const { randomBytes, randomUUID, createHash } = require('node:crypto');
const { once } = require('node:events');
const test = require('node:test');
const express = require('express');
const cors = require('cors');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { pgBin, startFixtureDatabase } = require('./fixtures/staffSessionPostgres');
const { BROWSER_PROTOCOL, BROWSER_COOKIE, BROWSER_AUDIENCE, browserRefreshDigest } = require('../src/modules/staff/config/adminSessionProtocol');
const { createAdminPersistentSessions, adminSessionCors } = require('../src/modules/staff/config/adminPersistentSessions');
const { createStaffIdentityRepository } = require('../src/modules/staff/repositories/staffIdentityRepository');
const { createStaffSessionRepository } = require('../src/modules/staff/repositories/staffSessionRepository');
const { createStaffPersistentSessionService } = require('../src/modules/staff/services/staffPersistentSessionService');
const { createStaffAuthRouter } = require('../src/modules/staff/routes/staffAuthRoutes');

const origin = 'https://admin.example.test';
const key = randomBytes(32);
const password = 'fixture password only';
const admin = randomUUID();
const otherAdmin = randomUUID();
const cafe = randomUUID();
const credential = result => ({ digest: browserRefreshDigest(result.raw) });
const tokenClaims = result => jwt.verify(result.data.accessToken, key, { audience: BROWSER_AUDIENCE });
const principal = result => {
  const { userId, sid, exp } = tokenClaims(result);
  return { userId, id: sid, exp };
};

async function createHttpFixture(t, staff, cutover) {
  const app = express();
  app.set('trust proxy', 'loopback');
  app.locals.staffAuthorization = staff;
  app.locals.adminPersistentSessions = cutover;
  app.use(cors(adminSessionCors(cutover, { origin: false })));
  const next = (req, res, forward) => forward();
  app.use('/api', createStaffAuthRouter(next, next, cutover));
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => { server.closeAllConnections(); return new Promise(resolve => server.close(resolve)); });
  return (path, { method = 'GET', headers, cookie, token, ref, body } = {}) =>
    fetch('http://127.0.0.1:' + server.address().port + '/api/' + path, {
      method, body: body === undefined ? undefined : JSON.stringify(body),
      headers: { Origin: origin, 'X-Forwarded-Proto': 'https', 'X-FitPod-Staff-Request': BROWSER_PROTOCOL,
        ...(cookie && { Cookie: cookie }), ...(token && { Authorization: 'Bearer ' + token }),
        ...(ref && { 'X-FitPod-Session-Ref': ref }), ...(body !== undefined && { 'Content-Type': 'application/json' }), ...headers },
    });
}

test('shared Admin browser sessions in disposable PostgreSQL', { skip: !pgBin, timeout: 90_000 }, async t => {
  const pool = await startFixtureDatabase(t);
  const repository = createStaffSessionRepository(pool);
  const service = createStaffPersistentSessionService(repository, key, BROWSER_PROTOCOL);
  const passwordHash = await bcrypt.hash(password, 4);
  await pool.query("INSERT INTO public.roles VALUES (1,'ADMIN'),(2,'CAFE_STAFF')");
  await pool.query(`INSERT INTO public.users VALUES
    ($1,'STAFF','ACTIVE',NULL,'Fixture Admin','admin@example.test',$4),
    ($2,'STAFF','ACTIVE',NULL,'Other Admin','other@example.test',$4),
    ($3,'STAFF','ACTIVE',NULL,'Fixture Cafe','cafe@example.test',$4)`, [admin, otherAdmin, cafe, passwordHash]);
  await pool.query('INSERT INTO public.staff_profiles VALUES ($1,1,NULL),($2,1,NULL),($3,2,NULL)', [admin, otherAdmin, cafe]);

  const login = (previous, ref, userId = admin) =>
    service.login({ userId, matchedPasswordHash: passwordHash }, previous, true, undefined, ref);
  const readSession = async result => (await pool.query('SELECT * FROM public.staff_sessions WHERE id=$1', [result.data.sessionRef])).rows[0];
  const generations = async ref => (await pool.query(`SELECT count(*)::int AS total,
    count(*) FILTER (WHERE consumed_at IS NULL)::int AS unused FROM public.staff_refresh_tokens WHERE session_id=$1`, [ref])).rows[0];
  const identity = createStaffIdentityRepository(pool.query.bind(pool));
  const staff = { signingKey: key, identityRepository: identity, revocationRepository: identity };
  const config = protocol => createAdminPersistentSessions(pool, staff, {
    ADMIN_PERSISTENT_SESSIONS_ENABLED: 'true', ADMIN_PERSISTENT_SESSION_PROTOCOL: protocol, ADMIN_SESSION_ORIGIN: origin,
  });

  await t.test('login, status, rotation and /me use one family and keep the idle deadline', async sub => {
    const request = await createHttpFixture(sub, staff, config(BROWSER_PROTOCOL));
    const loginRes = await request('admin/auth/login', { method: 'POST', body: { email: 'admin@example.test', password } });
    assert.equal(loginRes.status, 200);
    const cookieHeader = loginRes.headers.get('set-cookie');
    assert.match(cookieHeader, /^__Host-fitpod-admin-browser-refresh=v1\.[A-Za-z0-9_-]{43}; Path=\/; HttpOnly; Secure; SameSite=Strict$/);
    assert.doesNotMatch(cookieHeader, /Domain|Expires|Max-Age/i);
    const cookie = cookieHeader.split(';')[0];
    const raw = cookie.slice(BROWSER_COOKIE.length + 1);
    const { data } = await loginRes.json();
    assert.deepEqual(Object.keys(data).sort(), ['accessToken', 'expiresIn', 'idleExpiresAt', 'lastActivityAt', 'serverNow',
      'sessionRef', 'tokenType', 'user']);
    const claims = jwt.verify(data.accessToken, key, { audience: BROWSER_AUDIENCE });
    assert.equal(claims.sid, data.sessionRef);
    assert.equal(claims.exp, Math.floor(Date.parse(data.idleExpiresAt) / 1000));
    assert.equal(Date.parse(data.idleExpiresAt) - Date.parse(data.lastActivityAt), 900_000);
    const sqlRow = (await pool.query('SELECT token_digest FROM public.staff_refresh_tokens WHERE session_id=$1', [data.sessionRef])).rows[0];
    assert.deepEqual(sqlRow.token_digest, browserRefreshDigest(raw));
    assert.notDeepEqual(sqlRow.token_digest, createHash('sha256').update(raw).digest());
    const status = await request('admin/auth/session', { cookie, ref: data.sessionRef });
    assert.equal(status.status, 200);
    assert.equal(status.headers.get('set-cookie'), null);
    assert.equal(status.headers.get('cache-control'), 'no-store');
    const statusData = (await status.json()).data;
    assert.deepEqual(Object.keys(statusData).sort(), ['idleExpiresAt', 'lastActivityAt', 'serverNow', 'sessionRef']);
    assert.equal(statusData.idleExpiresAt, data.idleExpiresAt);
    assert.equal((await request('admin/auth/session', { ref: data.sessionRef })).status, 401);
    const rotated = await request('admin/auth/refresh', { method: 'POST', cookie, ref: data.sessionRef });
    assert.equal(rotated.status, 200);
    const { data: newer } = await rotated.json();
    assert.equal(newer.idleExpiresAt, data.idleExpiresAt);
    assert.equal(newer.lastActivityAt, data.lastActivityAt);
    assert.equal(newer.sessionRef, data.sessionRef);
    assert.notEqual(newer.accessToken, data.accessToken);
    assert.deepEqual(await generations(data.sessionRef), { total: 2, unused: 1 });
    for (const access of [data.accessToken, newer.accessToken]) {
      const me = await request('admin/auth/me', { token: access });
      assert.equal(me.status, 200);
      assert.equal((await me.json()).data.role, 'ADMIN');
      assert.equal(me.headers.get('access-control-allow-credentials'), null);
    }
    const cookie2 = rotated.headers.get('set-cookie').split(';')[0];
    const logout = () => request('admin/auth/logout', { method: 'POST', ref: data.sessionRef, cookie: cookie2 });
    for (const reply of [await logout(), await logout()]) {
      assert.equal(reply.status, 204);
      assert.match(reply.headers.get('set-cookie'), /^__Host-fitpod-admin-browser-refresh=; Path=\/; Expires=/);
    }
    for (const access of [data.accessToken, newer.accessToken]) {
      assert.equal((await request('admin/auth/me', { token: access })).status, 401);
    }
  });

  await t.test('rotation overlap, older replay and uncertain commits preserve atomic credential history', async () => {
    const first = await login();
    const seen = Promise.withResolvers();
    let loaded = 0;
    const racing = createStaffPersistentSessionService({ ...repository, async findCredential(...args) {
      const observed = await repository.findCredential(...args);
      if (++loaded === 2) seen.resolve();
      return observed;
    } }, key, BROWSER_PROTOCOL);
    const blocker = await pool.connect();
    await blocker.query('BEGIN');
    await blocker.query('SELECT id FROM public.users WHERE id=$1 FOR UPDATE', [admin]);
    const requests = Promise.all(Array.from({ length: 2 }, () => racing.refresh(credential(first))));
    try {
      await Promise.race([seen.promise, requests]);
    } finally {
      try { await blocker.query('ROLLBACK'); } finally { blocker.release(); }
    }
    const outcomes = await requests;
    const winner = outcomes.find(result => result.raw);
    assert.ok(winner);
    assert.deepEqual(outcomes.find(result => !result.raw), { error: 'STAFF_REFRESH_CONFLICT' });
    const latest = await service.refresh(credential(winner));
    assert.deepEqual(await generations(first.data.sessionRef), { total: 3, unused: 1 });
    assert.equal((await service.refresh({ digest: randomBytes(32) })).error, 'STAFF_SESSION_INVALID');
    assert.ok(await service.status(credential(latest)));
    assert.deepEqual(await service.refresh(credential(first)), { error: 'STAFF_SESSION_INVALID' });
    assert.equal(await service.status(credential(latest)), null);
    assert.equal((await readSession(first)).revocation_reason, 'refresh_reuse');
    const uncertain = await login();
    const acknowledgementLost = createStaffSessionRepository({
      async connect() {
        const db = await pool.connect();
        return {
          release: db.release.bind(db),
          async query(sql, values) {
            const result = await db.query(sql, values);
            if (sql === 'COMMIT') throw new Error('Fixture lost successful commit acknowledgement');
            return result;
          },
        };
      },
    });
    await assert.rejects(createStaffPersistentSessionService(acknowledgementLost, key, BROWSER_PROTOCOL)
      .refresh(credential(uncertain)), /lost successful commit acknowledgement/);
    assert.equal(await service.status(credential(uncertain)), null);
    assert.deepEqual(await generations(uncertain.data.sessionRef), { total: 2, unused: 1 });
    const recovered = await login(credential(uncertain), uncertain.data.sessionRef);
    assert.ok(recovered.raw);
    assert.deepEqual(await generations(uncertain.data.sessionRef), { total: 2, unused: 0 });
  });

  await t.test('concurrent password replacement binds account and prevents stale logout clearing', async sub => {
    const original = await login();
    const ref = original.data.sessionRef;
    assert.deepEqual(await login(credential(original), ref, otherAdmin), { error: 'STAFF_SESSION_MISMATCH' });
    assert.ok(await service.status(credential(original)));
    const pair = await Promise.all([login(credential(original), ref), login(credential(original), ref)]);
    const replacement = pair.find(result => result.raw);
    assert.ok(replacement);
    assert.deepEqual(pair.find(result => !result.raw), { error: 'STAFF_SESSION_MISMATCH' });
    assert.equal((await readSession(original)).revocation_reason, 'logout');
    assert.deepEqual(await generations(ref), { total: 1, unused: 0 });
    const request = await createHttpFixture(sub, staff, config(BROWSER_PROTOCOL));
    const currentCookie = BROWSER_COOKIE + '=' + replacement.raw;
    const oldCookie = BROWSER_COOKIE + '=' + original.raw;
    const stale = await request('admin/auth/logout', { method: 'POST', ref, cookie: currentCookie });
    assert.equal(stale.status, 409);
    assert.equal(stale.headers.get('set-cookie'), null);
    const retryOld = await request('admin/auth/logout', { method: 'POST', ref, cookie: oldCookie });
    assert.equal(retryOld.status, 204);
    assert.equal(retryOld.headers.get('set-cookie'), null);
    assert.equal((await request('admin/auth/refresh', { method: 'POST', ref, cookie: currentCookie })).status, 409);
    assert.equal((await request('admin/auth/logout', { method: 'POST', ref })).status, 401);
    assert.ok(await service.status(credential(replacement)));
    const bearerOnly = await request('admin/auth/logout', { method: 'POST', ref: replacement.data.sessionRef,
      token: replacement.data.accessToken });
    assert.equal(bearerOnly.status, 204);
    assert.equal(bearerOnly.headers.get('set-cookie'), null);
    assert.equal(await service.status(credential(replacement)), null);
  });

  await t.test('foreground throttle is session-wide and Continue and expiry use the database clock', async () => {
    const first = await login();
    const ref = first.data.sessionRef;
    const second = await service.refresh(credential(first));
    const expiry = first.data.idleExpiresAt.getTime();
    const throttled = await service.activity(principal(first), undefined, 'foreground');
    assert.equal(throttled.extended, false);
    assert.equal(throttled.idle_expires_at.getTime(), expiry);
    await pool.query(`WITH sample AS MATERIALIZED (SELECT clock_timestamp() AS at)
      UPDATE public.staff_sessions SET created_at=sample.at-interval '1 day', last_activity_at=sample.at-interval '20 seconds',
        idle_expires_at=sample.at+interval '14 minutes 40 seconds' FROM sample WHERE id=$1`, [ref]);
    const parallel = await Promise.all([first, second].map(result => service.activity(principal(result), undefined, 'foreground')));
    const accepted = parallel.find(row => row.extended);
    assert.ok(accepted);
    assert.equal(parallel.filter(row => row.extended).length, 1);
    for (const row of parallel) assert.equal(row.idle_expires_at.getTime(), accepted.idle_expires_at.getTime());
    const continued = await service.activity(principal(second), undefined, 'continue');
    assert.equal(continued.extended, true);
    assert.equal(continued.idle_expires_at - continued.last_activity_at, 900_000);
    assert.ok((await readSession(first)).created_at.getTime() < Date.now() - 3600_000);
    const [activity, refreshed] = await Promise.all([
      service.activity(principal(first), undefined, 'continue'),
      service.refresh(credential(second)),
    ]);
    assert.equal(activity.extended, true);
    assert.equal((await readSession(first)).idle_expires_at.getTime(), activity.idle_expires_at.getTime());
    assert.ok(tokenClaims(refreshed).exp * 1000 <= refreshed.data.idleExpiresAt.getTime());
    assert.deepEqual(await generations(ref), { total: 3, unused: 1 });
    // Set the sample in the fixture client only to test the real SQL predicate on both sides and at equality.
    for (const [offset, expected] of [[-1, true], [0, false], [1, false]]) {
      await repository.transaction(async db => {
        await db.query(`SELECT set_config('qualification.sample',
          (idle_expires_at + $2::int * interval '1 microsecond')::text,true)
          FROM public.staff_sessions WHERE id=$1`, [ref, offset]);
        const fixtureDb = { query: (sql, values) => db.query(sql.replaceAll('clock_timestamp()',
          "current_setting('qualification.sample')::timestamptz"), values) };
        const recorded = await repository.recordBrowserActivity(fixtureDb, ref, tokenClaims(second).exp + 900, false);
        assert.equal(Boolean(recorded), expected);
      });
    }
  });

  await t.test('logout racing rotation leaves all grants for the shared family unusable', async () => {
    const original = await login();
    const independent = await login();
    const bothSeen = Promise.withResolvers();
    let observations = 0;
    const racing = createStaffPersistentSessionService({ ...repository, async findCredential(...args) {
      const observed = await repository.findCredential(...args);
      if (++observations === 2) bothSeen.resolve();
      return observed;
    } }, key, BROWSER_PROTOCOL);
    const blocker = await pool.connect();
    await blocker.query('BEGIN');
    await blocker.query('SELECT id FROM public.users WHERE id=$1 FOR UPDATE', [admin]);
    const outcome = Promise.all([
      racing.refresh(credential(original)),
      racing.logout(undefined, credential(original), original.data.sessionRef),
    ]);
    try {
      await Promise.race([bothSeen.promise, outcome]);
    } finally {
      try { await blocker.query('ROLLBACK'); } finally { blocker.release(); }
    }
    const [rotation, loggedOut] = await outcome;
    assert.equal(loggedOut.clearCookie, true);
    for (const token of [original, ...(rotation.raw ? [rotation] : [])]) {
      assert.equal(await service.authorize(admin, token.data.sessionRef, tokenClaims(token).exp), null);
      assert.equal(await service.status(credential(token)), null);
    }
    assert.ok(await service.status(credential(independent)));
  });

  await t.test('a logout and password replacement carrying the same cookie cannot both write it', async () => {
    const original = await login();
    const ref = original.data.sessionRef;
    const [replacement, logout] = await Promise.all([
      login(credential(original), ref),
      service.logout(undefined, credential(original), ref),
    ]);
    assert.equal((await readSession(original)).revocation_reason, 'logout');
    if (replacement.raw) {
      assert.equal(logout.clearCookie, false);
      assert.ok(await service.status(credential(replacement)));
    } else {
      assert.deepEqual(replacement, { error: 'STAFF_SESSION_MISMATCH' });
      assert.equal(logout.clearCookie, true);
      assert.ok((await login()).raw);
    }
  });

  await t.test('lifecycle revocation, cleanup and database timeouts keep shared families fail closed', async () => {
    const original = await login();
    const newer = await service.refresh(credential(original));
    const separate = await login(undefined, undefined, otherAdmin);
    const waiting = Promise.withResolvers();
    const release = Promise.withResolvers();
    const revoke = service.withAccountRevocation(admin, 'account_suspended', async db => {
      await db.query("UPDATE public.users SET account_status='SUSPENDED' WHERE id=$1", [admin]);
      waiting.resolve();
      await release.promise;
    });
    await Promise.race([waiting.promise, revoke]);
    const pending = service.refresh(credential(newer));
    release.resolve();
    await revoke;
    assert.equal((await pending).error, 'STAFF_SESSION_INVALID');
    await pool.query("UPDATE public.users SET account_status='ACTIVE' WHERE id=$1", [admin]);
    assert.equal(await service.authorize(admin, original.data.sessionRef, tokenClaims(original).exp), null);
    await service.cleanup({ batchSize: 1, retentionSeconds: 0 });
    assert.deepEqual(await generations(separate.data.sessionRef), { total: 1, unused: 1 });
    assert.ok(await service.status(credential(separate)));
    const held = await pool.connect();
    await held.query('BEGIN');
    try {
      await held.query('SELECT id FROM public.users WHERE id=$1 FOR UPDATE', [otherAdmin]);
      await assert.rejects(service.refresh(credential(separate)), { code: '55P03' });
    } finally {
      try { await held.query('ROLLBACK'); } finally { held.release(); }
    }
    assert.ok(await service.status(credential(separate)));
  });

  await t.test('CORS, isolation and cookie parsing reject mismatched browser contracts', async sub => {
    const browser = await createHttpFixture(sub, staff, config(BROWSER_PROTOCOL));
    const tab = await createHttpFixture(sub, staff, config('tab-v1'));
    const legacy = await createHttpFixture(sub, staff);
    const old = await config('tab-v1').service.login({ userId: admin, matchedPasswordHash: passwordHash }, undefined, true);
    const shared = await login();
    const value = BROWSER_COOKIE + '=' + shared.raw;
    assert.equal((await browser('admin/auth/me', { token: old.data.accessToken })).status, 401);
    for (const request of [tab, legacy]) {
      assert.equal((await request('admin/auth/me', { token: shared.data.accessToken })).status, 401);
      assert.equal((await request('admin/auth/login', { method: 'POST', body: { email: 'admin@example.test', password } })).status, 403);
    }
    assert.equal((await browser('admin/auth/login', { method: 'POST', headers: { 'X-FitPod-Staff-Request': '1' },
      body: { email: 'admin@example.test', password } })).status, 403);
    assert.equal((await browser('cafe/auth/me', { token: shared.data.accessToken })).status, 401);
    assert.equal((await browser('admin/auth/session', { cookie: '__Host-fitpod-admin-refresh-' + old.data.tabSelector + '=' + old.raw })).status, 401);
    for (const cookie of [value + '; ' + value, BROWSER_COOKIE, BROWSER_COOKIE + '=v0.invalid',
      BROWSER_COOKIE + ' =v1.invalid']) {
      assert.equal((await browser('admin/auth/session', { cookie })).status, 400);
    }
    assert.equal((await browser('admin/auth/session', { cookie: 'fixture=' + 'a'.repeat(4096) })).status, 431);
    assert.equal((await browser('admin/auth/session', { cookie: value, headers: { 'X-FitPod-Tab': randomUUID() } })).status, 400);
    assert.equal((await browser('admin/auth/session', { cookie: value, headers: { Origin: 'https://foreign.example.test' } })).status, 403);
    assert.equal((await browser('admin/auth/activity', { method: 'POST', token: shared.data.accessToken, ref: randomUUID(),
      body: { kind: 'continue' } })).status, 409);
    const activity = await browser('admin/auth/activity', { method: 'POST', token: shared.data.accessToken,
      ref: shared.data.sessionRef, body: { kind: 'foreground' } });
    assert.equal(activity.status, 200);
    assert.equal((await activity.json()).data.extended, false);
    const opts = await browser('admin/auth/refresh', { method: 'OPTIONS', headers: { 'Access-Control-Request-Method': 'POST' } });
    assert.equal(opts.headers.get('access-control-allow-credentials'), 'true');
    assert.match(opts.headers.get('access-control-allow-headers'), /X-FitPod-Session-Ref/i);
    assert.doesNotMatch(opts.headers.get('access-control-allow-headers'), /X-FitPod-Tab/i);
    assert.equal((await browser('admin/bookings')).status, 404);
  });
});
