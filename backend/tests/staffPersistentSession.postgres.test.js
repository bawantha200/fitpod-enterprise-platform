const assert = require('node:assert/strict');
const { createHash, randomBytes, randomUUID } = require('node:crypto');
const { once } = require('node:events');
const test = require('node:test');
const bcrypt = require('bcryptjs');
const cors = require('cors');
const express = require('express');
const jwt = require('jsonwebtoken');
const { pgBin, startFixtureDatabase } = require('./fixtures/staffSessionPostgres');
const { adminSessionCors } = require('../src/modules/staff/config/adminPersistentSessions');
const { createStaffSessionRepository } = require('../src/modules/staff/repositories/staffSessionRepository');
const { createStaffIdentityRepository } = require('../src/modules/staff/repositories/staffIdentityRepository');
const { createStaffPersistentSessionService } = require('../src/modules/staff/services/staffPersistentSessionService');
const { createStaffAuthRouter } = require('../src/modules/staff/routes/staffAuthRoutes');

const key = randomBytes(32);
const admin = randomUUID();
const cafe = randomUUID();
const customer = randomUUID();
const origin = 'https://admin.example.test';
const cookieName = tab => '__Host-fitpod-admin-refresh-' + tab;
const digest = value => createHash('sha256').update(value).digest();
const credential = result => ({ tabSelector: result.data.tabSelector, digest: digest(result.raw) });
const claims = result => jwt.verify(result.data.accessToken, key);
const principal = result => {
  const decoded = claims(result);
  return { id: decoded.sid, userId: decoded.userId, exp: decoded.exp, tabSelector: result.data.tabSelector };
};
const pass = 'test-only fixture password';

test('Admin session lifecycle in a disposable PostgreSQL cluster', { skip: !pgBin, timeout: 80_000 }, async t => {
  const pool = await startFixtureDatabase(t);
  const repository = createStaffSessionRepository(pool);
  const service = createStaffPersistentSessionService(repository, key);
  const passwordHash = await bcrypt.hash(pass, 4);
  await pool.query("INSERT INTO public.roles VALUES (1, 'ADMIN'), (2, 'CAFE_STAFF')");
  await pool.query(`INSERT INTO public.users VALUES
    ($1,'STAFF','ACTIVE',NULL,'Fixture Admin','admin@example.test',$4),
    ($2,'STAFF','ACTIVE',NULL,'Fixture Cafe','cafe@example.test',$4),
    ($3,'CUSTOMER','ACTIVE',NULL,'Fixture Customer','customer@example.test',$4)`, [admin, cafe, customer, passwordHash]);
  await pool.query("INSERT INTO public.staff_profiles VALUES ($1,1,'fixture-admin'), ($2,2,'fixture-cafe')", [admin, cafe]);
  const login = (previous, mayAdd = true) => service.login({ userId: admin, matchedPasswordHash: passwordHash }, previous, mayAdd);
  const row = async result => (await pool.query('SELECT * FROM public.staff_sessions WHERE id=$1', [claims(result).sid])).rows[0];
  const update = (sql, values) => pool.query(sql, values);
  const forceDeadline = (result, offset) => update(`
    WITH sample AS MATERIALIZED (SELECT clock_timestamp() + $2::int * interval '1 millisecond' AS deadline)
    UPDATE public.staff_sessions SET created_at=sample.deadline-interval '2 day',
      last_activity_at=sample.deadline-interval '15 min',idle_expires_at=sample.deadline FROM sample WHERE id=$1`,
    [claims(result).sid, offset]);
  const lockUser = async () => {
    const db = await pool.connect();
    try {
      await db.query('BEGIN');
      await db.query('SELECT id FROM public.users WHERE id=$1 FOR UPDATE', [admin]);
    } catch (error) {
      db.release(true);
      throw error;
    }
    return async () => { try { await db.query('ROLLBACK'); } finally { db.release(); } };
  };

  await t.test('creation, exact inactivity interval, scoped digest and verified replacement', async () => {
    assert.equal((await service.login({ userId: admin, matchedPasswordHash: 'stale' }, undefined, true)).error, 'STAFF_SESSION_INVALID');
    for (const userId of [cafe, customer]) assert.equal(
      (await service.login({ userId, matchedPasswordHash: passwordHash }, undefined, true)).error, 'STAFF_SESSION_INVALID');
    const first = await login();
    const second = await login({ tabSelector: first.data.tabSelector, digest: randomBytes(32) });
    assert.notEqual(first.data.tabSelector, second.data.tabSelector);
    const created = await row(first);
    assert.equal(created.created_at.getTime(), created.last_activity_at.getTime());
    assert.equal(created.idle_expires_at - created.last_activity_at, 900_000);
    assert.equal(claims(first).exp, Math.floor(created.idle_expires_at.getTime() / 1000));
    assert.equal(claims(first).aud, 'fitpod-admin');
    const { rows: [initial] } = await pool.query('SELECT token_digest, generation FROM public.staff_refresh_tokens WHERE session_id=$1', [created.id]);
    assert.deepEqual(initial, { token_digest: digest(first.raw), generation: 1 });
    assert.equal(first.raw.length, 43);
    assert.equal((await login(undefined, false)).error, 'STAFF_COOKIE_LIMIT');
    assert.ok(await service.status(credential(first)));
    const replacement = await login(credential(first), false);
    assert.equal(replacement.replacedTab, first.data.tabSelector);
    assert.notEqual(replacement.data.tabSelector, first.data.tabSelector);
    assert.equal((await row(first)).revocation_reason, 'logout');
    assert.ok(await service.status(credential(second)));
  });

  await t.test('multi-day sessions, strict expiry and activity capped by JWT expiry', async () => {
    const active = await login();
    await forceDeadline(active, 60_000);
    const refreshed = await service.refresh(credential(active));
    const originalDeadline = (await row(active)).idle_expires_at;
    assert.equal(refreshed.data.idleExpiresAt.getTime(), originalDeadline.getTime());
    assert.ok(refreshed.data.expiresIn <= 60);
    assert.equal(await service.activity({ ...principal(refreshed), exp: Math.floor(Date.now() / 1000) }), null);
    const activity = await service.activity(principal(refreshed));
    assert.equal(activity.idle_expires_at - activity.now, 900_000);
    const renewed = await service.refresh(credential(refreshed));
    assert.ok(claims(renewed).exp > claims(refreshed).exp);
    assert.ok((await row(active)).created_at < new Date(Date.now() - 86_400_000));
    await forceDeadline(active, 0);
    assert.equal(await service.activity(principal(renewed)), null);
    assert.equal(await service.status(credential(renewed)), null);
    assert.equal(await service.authorize(admin, claims(renewed).sid, claims(renewed).exp), null);
    assert.equal((await service.refresh(credential(renewed))).error, 'STAFF_SESSION_INVALID');
    await forceDeadline(active, -1000);
    assert.equal(await service.activity(principal(renewed)), null);
    assert.equal((await row(active)).revoked_at, null);
  });

  await t.test('overlapping refresh losers do not revoke, later replay revokes all access JWTs', async () => {
    const first = await login();
    const before = (await row(first)).idle_expires_at;
    let observed = 0;
    let notify;
    const bothObserved = new Promise(resolve => { notify = resolve; });
    const observedService = createStaffPersistentSessionService({ ...repository, async findCredential(...args) {
      const hit = await repository.findCredential(...args);
      assert.equal(hit.consumed_at, null);
      if (++observed === 2) notify();
      return hit;
    } }, key);
    const unlock = await lockUser();
    const requests = Array.from({ length: 2 }, () => observedService.refresh(credential(first)));
    const settled = Promise.all(requests);
    try { await Promise.race([bothObserved, settled]); } finally { await unlock(); }
    const results = await settled;
    const winner = results.find(result => result.raw);
    assert.ok(winner);
    assert.deepEqual(results.find(result => result.error), { error: 'STAFF_REFRESH_CONFLICT' });
    assert.equal(winner.data.idleExpiresAt.getTime(), before.getTime());
    assert.equal(await service.status(credential(first)), null);
    assert.ok(await service.status(credential(winner)));
    assert.equal((await service.refresh({ ...credential(first), digest: randomBytes(32) })).error, 'STAFF_SESSION_INVALID');
    assert.ok(await service.status(credential(winner)));
    assert.equal((await service.refresh(credential(first))).error, 'STAFF_SESSION_INVALID');
    assert.equal((await row(first)).revocation_reason, 'refresh_reuse');
    for (const result of [first, winner]) assert.equal(await service.authorize(admin, claims(result).sid, claims(result).exp), null);
  });

  await t.test('lost refresh response cannot recover or disclose the successor', async () => {
    const first = await login();
    await service.refresh(credential(first));
    assert.equal(await service.status(credential(first)), null);
    assert.deepEqual(await service.refresh(credential(first)), { error: 'STAFF_SESSION_INVALID' });
    assert.equal((await row(first)).revocation_reason, 'refresh_reuse');
  });

  await t.test('logout races with refresh and preserves a separately authenticated tab', async () => {
    const first = await login();
    const other = await login();
    assert.equal((await service.logout(principal(first), credential(other), other.data.tabSelector)).error, 'STAFF_SESSION_MISMATCH');
    assert.ok(await service.status(credential(other)));
    const unlock = await lockUser();
    let notify;
    const bothObserved = new Promise(resolve => { notify = resolve; });
    let observations = 0;
    const racingService = createStaffPersistentSessionService({ ...repository, async findCredential(...args) {
      const hit = await repository.findCredential(...args);
      if (++observations === 2) notify();
      return hit;
    } }, key);
    const refresh = racingService.refresh(credential(first));
    const logout = racingService.logout(undefined, credential(first), first.data.tabSelector);
    const settled = Promise.all([refresh, logout]);
    try { await Promise.race([bothObserved, settled]); } finally { await unlock(); }
    const [rotation, revocation] = await settled;
    assert.equal(revocation.tabSelector, first.data.tabSelector);
    assert.equal((await row(first)).revocation_reason, 'logout');
    assert.equal(await service.status(credential(first)), null);
    if (rotation.raw) assert.equal(await service.status(credential(rotation)), null);
    assert.ok(await service.status(credential(other)));
  });

  await t.test('delayed activity cannot revive an expired session and committed revocation wins', async () => {
    const first = await login();
    const unlock = await lockUser();
    const activity = service.activity(principal(first));
    try { await forceDeadline(first, 0); } finally { await unlock(); }
    assert.equal(await activity, null);

    const second = await login();
    let entered;
    let finish;
    const writerEntered = new Promise(resolve => { entered = resolve; });
    const writerMayFinish = new Promise(resolve => { finish = resolve; });
    const revoke = service.withAccountRevocation(admin, 'operator_revoked', async () => {
      entered();
      await writerMayFinish;
    });
    await Promise.race([writerEntered, revoke]);
    const pending = service.activity(principal(second));
    finish();
    assert.ok((await revoke).revokedSessions >= 1);
    assert.equal(await pending, null);
    assert.equal((await row(second)).revocation_reason, 'operator_revoked');
  });

  await t.test('suspension, soft/hard deletion, demotion, reactivation and writer rollback', async () => {
    const changes = [
      ['account_suspended', "UPDATE public.users SET account_status='SUSPENDED' WHERE id=$1",
        "UPDATE public.users SET account_status='ACTIVE' WHERE id=$1"],
      ['account_deleted', 'UPDATE public.users SET deleted_at=clock_timestamp() WHERE id=$1',
        'UPDATE public.users SET deleted_at=NULL WHERE id=$1'],
      ['role_changed', 'UPDATE public.staff_profiles SET role_id=2 WHERE user_id=$1',
        'UPDATE public.staff_profiles SET role_id=1 WHERE user_id=$1'],
    ];
    for (const [reason, write, restore] of changes) {
      const current = await login();
      await assert.rejects(service.withAccountRevocation(admin, reason, async db => {
        await db.query(write, [admin]);
        throw new Error('fixture failure');
      }), /fixture failure/);
      assert.ok(await service.status(credential(current)));
      await service.withAccountRevocation(admin, reason, db => db.query(write, [admin]));
      assert.equal((await row(current)).revocation_reason, reason);
      assert.equal(await service.status(credential(current)), null);
      await update(restore, [admin]);
      assert.equal(await service.status(credential(current)), null);
    }
    const id = randomUUID();
    await update("INSERT INTO public.users VALUES ($1,'STAFF','ACTIVE',NULL,'Fixture','extra@example.test',$2)", [id, passwordHash]);
    await update('INSERT INTO public.staff_profiles VALUES ($1,1,NULL)', [id]);
    const current = await service.login({ userId: id, matchedPasswordHash: passwordHash }, undefined, true);
    await service.withAccountRevocation(id, 'account_deleted', db => db.query('DELETE FROM public.users WHERE id=$1', [id]));
    assert.equal(await service.status(credential(current)), null);
    assert.equal(await row(current), undefined);
  });

  await t.test('lock timeout and failed successor insertion release locks and roll back the consumed credential', async () => {
    const first = await login();
    const unlock = await lockUser();
    try { await assert.rejects(service.refresh(credential(first)), { code: '55P03' }); } finally { await unlock(); }
    const broken = createStaffPersistentSessionService({ ...repository, createCredential: (db, id, hash) =>
      repository.createCredential(db, id, hash, 1) }, key);
    await assert.rejects(broken.refresh(credential(first)), { code: '23505' });
    await assert.rejects(repository.transaction(db => db.query('SELECT pg_sleep(2)')), { code: '57014' });
    assert.ok(await service.status(credential(first)));
    assert.ok((await service.refresh(credential(first))).raw);
    assert.equal(pool.waitingCount, 0);
  });

  await t.test('cleanup batches children and never deletes active consumed digests', async () => {
    const first = await login();
    const second = await service.refresh(credential(first));
    const third = await service.refresh(credential(second));
    const expired = await login();
    await forceDeadline(expired, -1000);
    await assert.rejects(service.cleanup({ retentionSeconds: 0, batchSize: 501 }));
    const retained = await service.cleanup({ retentionSeconds: 60, batchSize: 500 });
    assert.ok(retained.expired >= 1);
    assert.equal((await row(expired)).revocation_reason, 'idle_expired');
    const bounded = await service.cleanup({ retentionSeconds: 0, batchSize: 1 });
    assert.ok(bounded.tokens <= 1 && bounded.sessions <= 1);
    const history = await pool.query('SELECT COUNT(*)::int AS count FROM public.staff_refresh_tokens WHERE session_id=$1', [claims(third).sid]);
    assert.equal(history.rows[0].count, 3);
    assert.ok(await service.status(credential(third)));
  });

  await t.test('PostgreSQL idle comparisons at one microsecond before, exactly at and after the deadline', async () => {
    // Substitute a fixed sample only in the test client. PostgreSQL evaluates the production predicates.
    const fixed = "current_setting('qualification.sample')::timestamptz";
    for (const [offset, eligible] of [[-1, true], [0, false], [1, false]]) {
      const current = await login();
      await repository.transaction(async db => {
        await db.query(`SELECT set_config('qualification.sample',
          (idle_expires_at + $2::integer * interval '1 microsecond')::text, true)
          FROM public.staff_sessions WHERE id=$1`, [claims(current).sid, offset]);
        const sampledDb = { query: (sql, values) => db.query(sql.replaceAll('clock_timestamp()', fixed), values) };
        assert.equal(Boolean(await repository.eligibleSession(sampledDb, null, null, credential(current))), eligible);
        assert.equal(Boolean(await repository.recordActivity(sampledDb, claims(current).sid, claims(current).exp + 60)), eligible);
      });
    }
  });

  await t.test('refresh waits for concurrent account revocation and fails closed for every affected tab', async () => {
    const first = await login();
    const second = await login();
    const writerEntered = Promise.withResolvers();
    const writerMayFinish = Promise.withResolvers();
    const revoking = service.withAccountRevocation(admin, 'account_suspended', async db => {
      await db.query("UPDATE public.users SET account_status='SUSPENDED' WHERE id=$1", [admin]);
      writerEntered.resolve();
      await writerMayFinish.promise;
    });
    await Promise.race([writerEntered.promise, revoking]);
    const observed = Promise.withResolvers();
    const racing = createStaffPersistentSessionService({ ...repository, async findCredential(...args) {
      const result = await repository.findCredential(...args);
      observed.resolve();
      return result;
    } }, key);
    const refreshing = racing.refresh(credential(first));
    try {
      await Promise.race([observed.promise, refreshing]);
    } finally {
      writerMayFinish.resolve();
    }
    assert.ok((await revoking).revokedSessions >= 2);
    assert.deepEqual(await refreshing, { error: 'STAFF_SESSION_INVALID' });
    await update("UPDATE public.users SET account_status='ACTIVE' WHERE id=$1", [admin]);
    for (const result of [first, second]) {
      assert.equal(await service.status(credential(result)), null);
      assert.equal((await row(result)).revocation_reason, 'account_suspended');
    }
  });

  await t.test('a lost COMMIT acknowledgement cannot return refresh credentials', async () => {
    const first = await login();
    const missingAck = createStaffSessionRepository({
      async connect() {
        const db = await pool.connect();
        return {
          release: db.release.bind(db),
          async query(sql, values) {
            const result = await db.query(sql, values);
            if (sql === 'COMMIT') throw new Error('Fixture lost commit acknowledgement');
            return result;
          },
        };
      },
    });
    const uncertain = createStaffPersistentSessionService(missingAck, key);
    await assert.rejects(uncertain.refresh(credential(first)), /Fixture lost commit acknowledgement/);
    assert.equal(await service.status(credential(first)), null);
    const { rows: [counts] } = await pool.query(
      'SELECT count(*)::int AS generations, count(*) FILTER (WHERE consumed_at IS NULL)::int AS unused ' +
      'FROM public.staff_refresh_tokens WHERE session_id=$1', [claims(first).sid]);
    assert.deepEqual(counts, { generations: 2, unused: 1 });
  });

  await t.test('older refresh history survives concurrent cleanup and remains tied to its session', async () => {
    const first = await login();
    const independent = await login();
    const second = await service.refresh(credential(first));
    const [third] = await Promise.all([service.refresh(credential(second)), service.cleanup({ batchSize: 2, retentionSeconds: 0 })]);
    assert.ok(await service.status(credential(third)));
    assert.ok(await service.status(credential(independent)));
    const { rows: [counts] } = await pool.query(
      'SELECT count(*)::int AS generations, count(*) FILTER (WHERE consumed_at IS NULL)::int AS unused ' +
      'FROM public.staff_refresh_tokens WHERE session_id=$1', [claims(first).sid]);
    assert.deepEqual(counts, { generations: 3, unused: 1 });
    assert.deepEqual(await service.refresh(credential(first)), { error: 'STAFF_SESSION_INVALID' });
    assert.equal(await service.status(credential(third)), null);
    assert.ok(await service.status(credential(independent)));
  });

  await t.test('concurrent password-authenticated replacements use distinct selectors and end the prior session', async () => {
    const first = await login();
    const [a, b] = await Promise.all([login(credential(first)), login(credential(first))]);
    assert.equal((await row(first)).revocation_reason, 'logout');
    assert.equal(await service.status(credential(first)), null);
    assert.notEqual(a.data.tabSelector, b.data.tabSelector);
    assert.notEqual(a.data.tabSelector, first.data.tabSelector);
    assert.notEqual(b.data.tabSelector, first.data.tabSelector);
    assert.ok(await service.status(credential(a)));
    assert.ok(await service.status(credential(b)));
  });

  await t.test('HTTP contracts, secure cookies, guard, credential isolation and privacy', async sub => {
    const app = express();
    app.set('trust proxy', 'loopback');
    const cutover = { origin, service };
    app.locals.adminPersistentSessions = cutover;
    const staff = createStaffIdentityRepository(pool.query.bind(pool));
    app.locals.staffAuthorization = { signingKey: key, identityRepository: staff, revocationRepository: staff };
    app.use(cors(adminSessionCors(cutover, { origin: '*' })));
    const next = (req, res, forward) => forward();
    app.use('/api', createStaffAuthRouter(next, next, cutover));
    const server = app.listen(0, '127.0.0.1');
    await once(server, 'listening');
    sub.after(() => { server.closeAllConnections(); return new Promise(resolve => server.close(resolve)); });
    const request = (path, { method = 'POST', headers = {}, body, tab, cookie, access } = {}) => fetch(
      'http://127.0.0.1:' + server.address().port + '/api/admin/auth/' + path,
      { method, headers: { Origin: origin, 'X-Forwarded-Proto': 'https', 'X-FitPod-Staff-Request': '1',
        ...(tab && { 'X-FitPod-Tab': tab }), ...(cookie && { Cookie: cookie }),
        ...(access && { Authorization: 'Bearer ' + access }), ...(body && { 'Content-Type': 'application/json' }), ...headers }, body });
    const signin = password => request('login', { body: JSON.stringify({ email: 'admin@example.test', password }) });
    assert.equal((await signin('bad password')).status, 401);
    const loginResponse = await signin(pass);
    assert.equal(loginResponse.status, 200);
    assert.equal(loginResponse.headers.get('cache-control'), 'no-store');
    const setCookie = loginResponse.headers.get('set-cookie');
    const { data } = await loginResponse.json();
    assert.deepEqual(Object.keys(data).sort(), ['accessToken', 'expiresIn', 'idleExpiresAt', 'tabSelector', 'tokenType', 'user']);
    const tab = data.tabSelector;
    assert.ok(setCookie.startsWith(cookieName(tab) + '='));
    assert.match(setCookie, /; Path=\/; HttpOnly; Secure; SameSite=Strict$/);
    assert.doesNotMatch(setCookie, /Domain|Max-Age|Expires/i);
    const access = data.accessToken;
    const cookie = setCookie.split(';')[0];
    const status = args => request('session', { method: 'GET', tab, cookie, ...args });
    const good = await status();
    assert.equal(good.status, 204);
    assert.equal(good.headers.get('access-control-allow-credentials'), 'true');
    assert.equal(good.headers.get('access-control-allow-origin'), origin);
    assert.equal(good.headers.get('set-cookie'), null);
    assert.equal((await status({ tab: randomUUID() })).status, 401);
    const refused = await status({ headers: { Origin: 'https://other.example.test' } });
    assert.equal(refused.status, 403);
    assert.equal(refused.headers.get('access-control-allow-origin'), null);
    assert.equal((await status({ headers: { 'X-FitPod-Staff-Request': '' } })).status, 403);
    assert.equal((await status({ headers: { 'X-Forwarded-Proto': 'http' } })).status, 403);
    assert.equal((await status({ cookie: cookie + '; ' + cookie })).status, 400);
    assert.equal((await status({ cookie: 'unrelated=' + 'a'.repeat(4096) })).status, 431);
    assert.equal((await status({ cookie: [cookie, ...Array.from({ length: 8 }, () => cookieName(randomUUID()) + '=x')].join('; ') })).status, 431);
    const me = () => request('me', { method: 'GET', access });
    const meResponse = await me();
    assert.equal(meResponse.status, 200);
    assert.equal(meResponse.headers.get('access-control-allow-credentials'), null);
    assert.equal((await meResponse.json()).data.employeeCode, 'fixture-admin');
    const decoded = jwt.decode(access);
    for (const sid of [undefined, 'invalid', randomUUID()]) {
      const wrong = jwt.sign({ ...decoded, sid }, key, { algorithm: 'HS256' });
      assert.equal((await request('me', { method: 'GET', access: wrong })).status, 401);
    }
    for (const wrong of [{ aud: 'fitpod-cafe', role: 'CAFE_STAFF' }, { userType: 'CUSTOMER' }]) {
      assert.equal((await request('me', { method: 'GET', access: jwt.sign({ ...decoded, ...wrong }, key) })).status, 401);
    }
    for (const body of ['{"kind":"background"}', '{"kind":"continue","sentAt":1}', '{"fixture-secret"']) {
      const rejected = await request('activity', { body, tab, access });
      assert.equal(rejected.status, 400);
      assert.doesNotMatch(await rejected.text(), /fixture-secret/);
    }
    const continued = await request('activity', { body: '{"kind":"continue"}', tab, access });
    assert.equal(continued.status, 200);
    const result = (await continued.json()).data;
    assert.equal(Date.parse(result.idleExpiresAt) - Date.parse(result.serverTime), 900_000);
    const rotated = await request('refresh', { tab, cookie });
    assert.equal(rotated.status, 200);
    const renewedCookie = rotated.headers.get('set-cookie').split(';')[0];
    const { data: renewed } = await rotated.json();
    assert.equal(jwt.decode(renewed.accessToken).sid, decoded.sid);
    await staff.revoke({ tokenHash: digest(access).toString('hex'), expiresAt: decoded.exp });
    assert.equal((await me()).status, 401);
    assert.equal((await request('me', { method: 'GET', access: renewed.accessToken })).status, 200);
    const cafeLogin = await fetch('http://127.0.0.1:' + server.address().port + '/api/cafe/auth/login', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'cafe@example.test', password: pass }),
    });
    assert.equal(cafeLogin.status, 200);
    assert.equal(cafeLogin.headers.get('set-cookie'), null);
    const cafeJwt = jwt.decode((await cafeLogin.json()).data.accessToken);
    assert.equal(cafeJwt.sid, undefined);
    assert.equal(cafeJwt.aud, 'fitpod-cafe');
    const revoke = await request('logout', { tab, cookie: renewedCookie });
    assert.equal(revoke.status, 204);
    assert.ok(revoke.headers.get('set-cookie').startsWith(cookieName(tab) + '=;'));
    assert.match(revoke.headers.get('set-cookie'), /Expires=.*HttpOnly; Secure; SameSite=Strict/);
    assert.equal((await me()).status, 401);
    assert.equal((await request('me', { method: 'GET', access: renewed.accessToken })).status, 401);
    assert.equal((await status({ cookie: renewedCookie })).status, 401);

    const eligible = await signin(pass);
    assert.equal(eligible.status, 200);
    const eligibleCookie = eligible.headers.get('set-cookie').split(';')[0];
    const { data: eligibleData } = await eligible.json();
    await pool.query('ALTER TABLE public.staff_sessions RENAME TO fixture_unavailable_sessions');
    try {
      const identity = await request('me', { method: 'GET', access: eligibleData.accessToken });
      const probe = await request('session', { method: 'GET', tab: eligibleData.tabSelector, cookie: eligibleCookie });
      for (const unavailable of [identity, probe]) {
        assert.equal(unavailable.status, 503);
        assert.equal(unavailable.headers.get('set-cookie'), null);
        assert.doesNotMatch(await unavailable.text(), /fixture_unavailable|staff_sessions/);
      }
    } finally {
      await pool.query('ALTER TABLE public.fixture_unavailable_sessions RENAME TO staff_sessions');
    }
  });
});
