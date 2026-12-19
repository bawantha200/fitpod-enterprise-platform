const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const http = require('node:http');
const net = require('node:net');
const { once } = require('node:events');
const { before, after, test } = require('node:test');
const { setTimeout: delay } = require('node:timers/promises');
const { isolate, NOW, ADMIN_ID, CAFE_ID, KEY, OTHER_KEY, claims, cafeClaims, compact, identity, deferred } = require('./staffQualificationSupport.cjs');

const isolation = isolate({ loopback: true });
const express = require('express');
const requireAdminAuth = require('../src/modules/staff/middleware/requireAdminAuth');
const requireCafeStaffAuth = require('../src/modules/staff/middleware/requireCafeStaffAuth');
const app = express();
const root = '/__qualification';
const adminPath = `${root}/admin`;
const cafePath = `${root}/cafe`;
const adminToken = compact();
const cafeToken = compact(cafeClaims());
const customerToken = compact({ userId: ADMIN_ID, userType: 'CUSTOMER', exp: NOW + 30 }, { key: OTHER_KEY });
const legacy = compact({ userId: ADMIN_ID, userType: 'STAFF', role: 'ADMIN', exp: NOW + 30 }, { key: OTHER_KEY });
const revokedToken = compact(claims({ jti: 'revoked-fixture' }));
const revokedDigest = createHash('sha256').update(revokedToken).digest('hex');
const marker = 'synthetic-error-marker';
const repositoryError = new Error(`${marker} ${adminToken} ${revokedDigest} synthetic-password postgresql://fixture.invalid/db`);
const sockets = new Set(), observations = new Map(), downstreamErrors = [];
const counts = { http: 0, raw: 0, closed: false };
const roster = new Map([[ADMIN_ID, identity()], [CAFE_ID, identity(CAFE_ID, 'CAFE_STAFF')]]);
const originalDependencies = {
  signingKey: KEY, now: () => NOW,
  revocationRepository: { isRevoked: digest => digest === revokedDigest },
  identityRepository: { findEligibleStaff: id => roster.get(id) ?? null },
};
app.locals.staffAuthorization = originalDependencies;
app.use(express.json({ limit: '8kb' }));
app.use((req, res, next) => {
  req.user = { id: 'upstream-fixture', userId: 'upstream-fixture', role: 'ADMIN', secret: 'upstream-marker' };
  const id = req.get('X-Qualification-Case');
  const observation = { calls: 0, close: 0 };
  req.qualification = observation;
  observations.set(id, observation);
  res.once('finish', () => { observation.user = req.user; observation.close++; });
  next();
});

function send(route) {
  return (req, res) => {
    req.qualification.calls++;
    res.json({ route, user: req.user });
  };
}

app.all(adminPath, requireAdminAuth, send('admin'));
app.all(`${adminPath}/:ignored`, requireAdminAuth, send('admin'));
app.all(cafePath, requireCafeStaffAuth, send('cafe'));
app.get(`${root}/throw`, requireAdminAuth, (req) => { req.qualification.calls++; throw repositoryError; });
app.get(`${root}/reject`, requireAdminAuth, async (req) => { req.qualification.calls++; throw repositoryError; });
const router = express.Router();
router.use(requireAdminAuth);
const bookingRoutes = [['/summary','summary'], ['/','list'], ['/calendar','calendar'], ['/export/preview','preview'],
  ['/export.csv','export.csv'], ['/:bookingId','detail']];
for (const [path, label] of bookingRoutes) router.get(path, send(label));
app.use(`${root}/booking`, router);
app.use((error, req, res, next) => {
  downstreamErrors.push(error === repositoryError);
  if (res.headersSent) return next(error);
  return res.status(500).set('Cache-Control', 'no-store').json({ success: false, data: { code: 'QUALIFICATION_DOWNSTREAM_FAILURE' } });
});

const server = http.createServer({ maxHeaderSize: 8192, headersTimeout: 2000, requestTimeout: 2000 }, app);
function trackSocket(socket) {
  sockets.add(socket);
  socket.once('close', () => sockets.delete(socket));
}
server.on('connection', trackSocket);
let port, sequence = 0;
before(async () => {
  const ready = once(server, 'listening');
  server.listen({ host: '127.0.0.1', port: 0 });
  await ready;
  port = server.address().port;
}, { timeout: 3000 });
after(async () => {
  try {
    const socketClosures = [...sockets].map(socket => new Promise(resolve => {
      socket.once('close', resolve);
      socket.destroy();
    }));
    if (server.listening) {
      const closed = once(server, 'close');
      server.close();
      await closed;
    }
    await Promise.all(socketClosures);
    counts.closed = !server.listening;
    assert.equal(server.listening, false);
    assert.equal(server.address(), null);
    assert.equal(sockets.size, 0);
  } finally {
    console.info('HTTP qualification isolation', JSON.stringify({ ...counts, ...isolation.stats, openSockets: sockets.size }));
    isolation.finish();
  }
}, { timeout: 3000 });

function request({ path = adminPath, authorization, headers, method = 'GET', body, signal, caseId } = {}) {
  const id = caseId ?? `http-${++sequence}`;
  counts.http++;
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, path, method, agent: false, signal,
      headers: { 'X-Qualification-Case': id, ...(authorization !== undefined && { Authorization: authorization }), ...headers } }, res => {
      res.setEncoding('utf8');
      let data = '';
      res.on('data', chunk => { data += chunk; });
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, data, observation: observations.get(id) }));
      res.on('error', reject);
    });
    req.once('socket', trackSocket);
    req.on('error', reject);
    req.setTimeout(1500, () => req.destroy(Error('qualification HTTP timeout')));
    req.end(body);
  });
}

function raw(lines) {
  const id = `raw-${++sequence}`;
  counts.raw++;
  return new Promise((resolve, reject) => {
    const socket = net.createConnection({ host: '127.0.0.1', port });
    trackSocket(socket);
    let response = '';
    socket.setEncoding('utf8');
    socket.setTimeout(1500, () => socket.destroy(Error('qualification raw timeout')));
    socket.on('error', reject);
    socket.on('data', chunk => { response += chunk; });
    socket.once('connect', () => socket.write([`GET ${adminPath} HTTP/1.1`, 'Host: 127.0.0.1', `X-Qualification-Case: ${id}`, ...lines, 'Connection: close', '', ''].join('\r\n')));
    socket.once('end', () => {
      const split = response.indexOf('\r\n\r\n');
      const [status, ...head] = response.slice(0, split).split('\r\n');
      const headers = Object.fromEntries(head.map(line => [line.slice(0,line.indexOf(':')).toLowerCase(), line.slice(line.indexOf(':') + 1).trim()]));
      resolve({ status: Number(status.split(' ')[1]), headers, data: response.slice(split + 4), observation: observations.get(id) });
    });
  });
}

const bearer = token => `Bearer ${token}`;
const required = 'STAFF_AUTH_REQUIRED', invalid = 'STAFF_AUTH_INVALID', forbidden = 'STAFF_ACCESS_DENIED', unavailable = 'STAFF_AUTH_UNAVAILABLE';

function expectAllowed(response, userId, role, route, head = false) {
  assert.equal(response.status, 200);
  assert.equal(response.observation.calls, 1);
  assert.equal(response.observation.close, 1);
  const user = { id: userId, userId, userType: 'STAFF', role };
  assert.deepEqual(response.observation.user, user);
  if (head) assert.equal(response.data, '');
  else assert.deepEqual(JSON.parse(response.data), { route, user });
}

function expectDenied(response, status, code) {
  assert.equal(response.status, status);
  assert.match(response.headers['content-type'], /^application\/json/);
  assert.equal(response.headers['cache-control'], 'no-store');
  assert.equal(response.headers['www-authenticate'], status === 401 ? 'Bearer' : undefined);
  const body = JSON.parse(response.data);
  assert.equal(body.success, false);
  assert.equal(typeof body.message, 'string');
  assert.deepEqual(body.data, { code });
  assert.equal(response.observation.calls, 0);
  assert.equal(response.observation.close, 1);
  assert.equal(response.observation.user, undefined);
}

test('H01–H16/H18–H19 actual Express Bearer and portal decisions', { timeout: 5000 }, async () => {
  expectAllowed(await request({ authorization: bearer(adminToken) }), ADMIN_ID, 'ADMIN', 'admin');
  expectAllowed(await request({ path: cafePath, authorization: bearer(cafeToken) }), CAFE_ID, 'CAFE_STAFF', 'cafe');
  for (const [path, authorization, code] of [
    [cafePath, bearer(adminToken)], [adminPath, bearer(cafeToken)], [adminPath, bearer(customerToken)], [cafePath, bearer(customerToken)],
    [adminPath, bearer(legacy)], [adminPath, undefined, required], [adminPath, ''], [adminPath, 'Basic eHg='], [adminPath, 'Bearer'],
    [adminPath, `Bearer  ${adminToken}`], [adminPath, `Bearer\t${adminToken}`], [adminPath, `${bearer(adminToken)}, ${bearer(adminToken)}`],
    [adminPath, 'Bearer malformed.token'], [adminPath, `Bearer ${'a'.repeat(4200)}`],
  ]) expectDenied(await request({ path, authorization }), 401, code ?? invalid);
  for (const scheme of ['bearer', 'bEaReR']) expectAllowed(await request({ authorization: `${scheme} ${adminToken}` }), ADMIN_ID, 'ADMIN', 'admin');
});

test('H17 raw duplicate fields are denied in both orders and regardless of capitalization', { timeout: 5000 }, async () => {
  const valid = `Authorization: ${bearer(adminToken)}`;
  for (const lines of [[valid, valid], [valid, 'Authorization: Bearer broken'], ['Authorization: Bearer broken', valid],
    [valid, `aUtHoRiZaTiOn: ${bearer(cafeToken)}`], [valid, 'authorization:'], ['authorization:', valid],
    [valid, 'authorization: Basic eHg='], [`Authorization: ${bearer(cafeToken)}`, valid],
    [`Authorization: ${bearer(adminToken)}, ${bearer(cafeToken)}`]]) expectDenied(await raw(lines), 401, invalid);
  expectAllowed(await raw([valid]), ADMIN_ID, 'ADMIN', 'admin');
});

test('raw parser characterization: outer whitespace normalization and parser-level errors', { timeout: 5000 }, async () => {
  const outer = await raw([`Authorization: \t${bearer(adminToken)} \t`]);
  assert.ok([200, 401].includes(outer.status));
  if (outer.status === 200) expectAllowed(outer, ADMIN_ID, 'ADMIN', 'admin');
  else expectDenied(outer, 401, invalid);
  console.info(`raw outer whitespace characterization: HTTP ${outer.status}`);
  for (const [header, status] of [[`Authorization: Bearer ${'a'.repeat(9000)}`, 431], ['Authorization: Bearer a\u0001b', 400]]) {
    const reply = await raw([header]);
    assert.equal(reply.status, status);
    assert.equal(reply.observation, undefined);
    assert.equal(reply.headers['www-authenticate'], undefined);
  }
});

test('H20–H24 and forwarded headers cannot override trusted composition or current identity', { timeout: 5000 }, async () => {
  const forwarded = { 'X-User-ID': CAFE_ID, 'X-Role': 'ADMIN', 'X-Forwarded-User': CAFE_ID,
    'X-Forwarded-Email': 'fixture@example.invalid', 'X-Forwarded-Host': 'cafe.example.invalid', 'X-Forwarded-Proto': 'https',
    Host: 'admin.example.invalid', Origin: 'https://cafe.example.invalid', Referer: 'https://cafe.example.invalid/',
    'Cf-Access-Authenticated-User-Email': 'fixture@example.invalid', 'Cf-Access-Jwt-Assertion': adminToken, 'X-Staff-Token': adminToken };
  const body = JSON.stringify({ token: adminToken, userId: CAFE_ID, role: 'ADMIN', aud: 'fitpod-cafe', now: 1,
    app: { locals: { staffAuthorization: { signingKey: 'fixture', identityRepository: {}, revocationRepository: {} } } } });
  for (const options of [{ path: `${adminPath}?token=${adminToken}`, headers: forwarded },
    { method: 'POST', headers: { ...forwarded, 'Content-Type': 'application/json' }, body },
    { headers: { ...forwarded, Cookie: `token=${adminToken}` } }]) {
    expectDenied(await request(options), 401, required);
  }
  const valid = compact(claims({ password_hash: 'fixture', employee_code: 'fixture', name: 'fixture', email: 'fixture' }));
  expectAllowed(await request({ path: `${adminPath}/${CAFE_ID}?userId=${CAFE_ID}&role=CAFE_STAFF`, authorization: bearer(valid),
    method: 'POST', headers: { ...forwarded, 'Content-Type': 'application/json' }, body }), ADMIN_ID, 'ADMIN', 'admin');
  expectDenied(await request({ path: cafePath, authorization: bearer(adminToken), headers: forwarded }), 401, invalid);
  expectDenied(await request({ authorization: bearer(compact(claims(), { key: OTHER_KEY })), method: 'POST',
    headers: { ...forwarded, 'Content-Type': 'application/json' }, body }), 401, invalid);
});

test('HTTP errors and HE01–HE10 Express async behavior', { timeout: 5000 }, async () => {
  const authorization = bearer(adminToken);
  let denied;
  try {
    roster.set(ADMIN_ID, identity(ADMIN_ID, 'CAFE_STAFF'));
    denied = await request({ authorization });
    expectDenied(denied, 403, forbidden);
    roster.delete(ADMIN_ID);
    const missing = await request({ authorization });
    expectDenied(missing, 403, forbidden);
    assert.deepEqual(JSON.parse(denied.data), JSON.parse(missing.data));
    roster.set(ADMIN_ID, identity());
    for (const options of [undefined,
      { ...originalDependencies, revocationRepository: { isRevoked() { throw repositoryError; } } },
      { ...originalDependencies, identityRepository: { async findEligibleStaff() { throw repositoryError; } } },
      { ...originalDependencies, now() { throw repositoryError; } }]) {
      app.locals.staffAuthorization = options;
      const reply = await request({ authorization });
      expectDenied(reply, 503, unavailable);
      for (const secret of [marker, adminToken, revokedDigest, 'synthetic-password', 'postgresql://fixture.invalid/db', 'stack']) {
        assert.equal(reply.data.includes(secret), false);
      }
    }
  } finally {
    roster.set(ADMIN_ID, identity());
    app.locals.staffAuthorization = originalDependencies;
  }
  for (const route of ['throw','reject']) {
    const reply = await request({ path: `${root}/${route}`, authorization });
    assert.equal(reply.status, 500);
    assert.equal(reply.observation.calls, 1);
    assert.equal(reply.observation.close, 1);
    assert.deepEqual(JSON.parse(reply.data), { success: false, data: { code: 'QUALIFICATION_DOWNSTREAM_FAILURE' } });
  }
  assert.deepEqual(downstreamErrors, [true, true]);
});

test('QJ11 over HTTP: signed null payload must return a sanitized 401', { timeout: 3000 }, async () => {
  expectDenied(await request({ authorization: bearer(compact('null')) }), 401, invalid);
});

const duplicateHeaderToken = compact(claims(), { protectedHeader: '{"alg":"HS256","alg":"HS256"}' });
const duplicatePayloadToken = compact(`{"\\u0072ole":"ADMIN",${JSON.stringify(claims()).slice(1)}`);

test('remediation HTTP: invalid shapes and duplicate properties never reach repositories', { timeout: 3000 }, async () => {
  let calls = 0;
  try {
    app.locals.staffAuthorization = { ...originalDependencies,
      revocationRepository: { isRevoked() { calls++; return false; } },
      identityRepository: { findEligibleStaff() { calls++; return identity(); } },
    };
    for (const token of [compact('[]'), compact('true'), duplicateHeaderToken, duplicatePayloadToken]) {
      expectDenied(await request({ authorization: bearer(token) }), 401, invalid);
    }
    assert.equal(calls, 0);
  } finally { app.locals.staffAuthorization = originalDependencies; }
});

test('remediation HTTP: both portals deny expiry reached in either repository', { timeout: 5000 }, async () => {
  try {
    for (const [path, tokenClaims, row] of [[adminPath, claims, identity()], [cafePath, cafeClaims, identity(CAFE_ID, 'CAFE_STAFF')]]) {
      for (const stage of ['revocation', 'identity']) {
        let wall = NOW;
        const calls = [];
        app.locals.staffAuthorization = { ...originalDependencies, now: () => wall,
          revocationRepository: { async isRevoked() {
            calls.push('revocation');
            await delay(1);
            if (stage === 'revocation') wall++;
            return false;
          } },
          identityRepository: { async findEligibleStaff() {
            calls.push('identity');
            await delay(1);
            if (stage === 'identity') wall++;
            return row;
          } },
        };
        expectDenied(await request({ path, authorization: bearer(compact(tokenClaims({ exp: NOW + 1 }))) }), 401, invalid);
        assert.deepEqual(calls, ['revocation', 'identity']);
      }
    }
  } finally { app.locals.staffAuthorization = originalDependencies; }
});

test('remediation HTTP: stage and total deadline, harmless late replies, and strict result validation', { timeout: 5000 }, async () => {
  try {
    for (const [stage, deadlines, rejectLate, path] of [
      ['revocation', { revocationMs: 30 }, false, adminPath],
      ['identity', { identityMs: 30 }, true, cafePath],
      ['identity', { totalMs: 30, identityMs: 100 }, false, adminPath],
    ]) {
      const block = deferred();
      let pending;
      let cancellation = 0;
      const calls = [];
      const repository = (name, value, ctx) => {
        calls.push(name);
        if (stage !== name) return value;
        pending = ctx;
        ctx.signal.addEventListener('abort', () => { cancellation++; }, { once: true });
        return block.promise.then(() => {
          if (rejectLate) throw repositoryError;
          return value;
        });
      };
      const portalToken = path === cafePath ? cafeToken : adminToken;
      const row = path === cafePath ? identity(CAFE_ID, 'CAFE_STAFF') : identity();
      app.locals.staffAuthorization = { ...originalDependencies, deadlines,
        revocationRepository: { isRevoked: (digest, ctx) => repository('revocation', false, ctx) },
        identityRepository: { findEligibleStaff: (id, ctx) => repository('identity', row, ctx) },
      };
      let response;
      try {
        response = await request({ path, authorization: bearer(portalToken) });
        expectDenied(response, 503, unavailable);
        assert.equal(cancellation, 1);
        assert.ok(pending.remainingMs > 0 && pending.remainingMs <= 30);
        assert.deepEqual(calls, stage === 'revocation' ? ['revocation'] : ['revocation', 'identity']);
      } finally { block.resolve(); }
      await delay(0);
      expectDenied(response, 503, unavailable);
    }
    app.locals.staffAuthorization = { ...originalDependencies, identityRepository: { findEligibleStaff: () => ({ id: ADMIN_ID }) } };
    expectDenied(await request({ authorization: bearer(adminToken) }), 503, unavailable);
  } finally { app.locals.staffAuthorization = originalDependencies; }
});

test('T31–T32 Express disconnect cancels each pending stage without a response or downstream identity', { timeout: 5000 }, async () => {
  try {
    for (const stage of ['revocation', 'identity']) {
      const client = new AbortController();
      const entered = deferred();
      const cancelled = deferred();
      const work = deferred();
      let wasCancelled = false;
      const calls = [];
      const repository = (name, value, ctx) => {
        calls.push(name);
        if (stage !== name) return value;
        ctx.signal.addEventListener('abort', () => {
          wasCancelled = true;
          cancelled.resolve();
          if (stage === 'revocation') work.resolve(); // Cooperative revocation fixture.
        }, { once: true });
        entered.resolve();
        return work.promise.then(() => value); // Identity fixture settles late, ignoring abort.
      };
      app.locals.staffAuthorization = { ...originalDependencies,
        revocationRepository: { isRevoked: (digest, ctx) => repository('revocation', false, ctx) },
        identityRepository: { findEligibleStaff: (id, ctx) => repository('identity', identity(), ctx) },
      };
      const caseId = `disconnect-${stage}`;
      const response = assert.rejects(request({ caseId, authorization: bearer(adminToken), signal: client.signal }), { name: 'AbortError' });
      try {
        await entered.promise;
        client.abort();
        await response;
        await cancelled.promise;
        assert.equal(wasCancelled, true);
      } finally { work.resolve(); }
      await delay(0);
      assert.deepEqual(observations.get(caseId), { calls: 0, close: 0 });
      assert.deepEqual(calls, stage === 'revocation' ? ['revocation'] : ['revocation', 'identity']);
    }
  } finally { app.locals.staffAuthorization = originalDependencies; }
});

test('concurrent real HTTP requests isolate credentials, deadlines, and cancellation', { timeout: 5000 }, async () => {
  const missingId = 'aaaaaaaa-bbbb-4ccc-8ddd-aaaaaaaaaaaa';
  const failedId = 'bbbbbbbb-aaaa-4ccc-8ddd-bbbbbbbbbbbb';
  const wrongRoleId = 'cccccccc-aaaa-4bbb-8ddd-cccccccccccc';
  const expireId = 'dddddddd-aaaa-4bbb-8ddd-dddddddddddd';
  const timeoutId = 'eeeeeeee-aaaa-4bbb-8ddd-eeeeeeeeeeee';
  const timedRevocation = compact(claims({ jti: 'pending-revocation' }));
  const pendingDigest = createHash('sha256').update(timedRevocation).digest('hex');
  const pending = deferred();
  const cancellation = new Set();
  const finished = [];
  let wall = NOW;
  const stall = ctx => {
    ctx.signal.addEventListener('abort', () => cancellation.add(ctx.signal), { once: true });
    return pending.promise;
  };
  try {
    app.locals.staffAuthorization = {
      ...originalDependencies,
      now: () => wall,
      deadlines: { revocationMs: 120, identityMs: 120, totalMs: 220 },
      revocationRepository: { isRevoked: (digest, ctx) => digest === pendingDigest ? stall(ctx) : digest === revokedDigest },
      identityRepository: { async findEligibleStaff(id, ctx) {
        if (id === timeoutId) return stall(ctx);
        if (id === expireId) {
          wall = NOW + 1;
          return identity(id);
        }
        await delay(id === ADMIN_ID ? 60 : 4);
        if (id === failedId) throw repositoryError;
        return id === wrongRoleId ? identity(id, 'CAFE_STAFF') : roster.get(id) ?? null;
      } },
    };
    const cases = [
      [adminPath, adminToken], [cafePath, cafeToken], [adminPath, compact(claims(), { key: OTHER_KEY })],
      [adminPath, revokedToken], [adminPath, compact(claims({ userId: missingId }))],
      [adminPath, compact(claims({ userId: wrongRoleId }))], [adminPath, compact(claims({ userId: failedId }))],
      [adminPath, duplicatePayloadToken], [adminPath, compact(claims({ userId: expireId, exp: NOW + 1 }))],
      [adminPath, timedRevocation], [adminPath, compact(claims({ userId: timeoutId }))],
    ];
    const responses = await Promise.all(cases.map(async ([path, token], index) => {
      const response = await request({ path, authorization: bearer(token) });
      finished.push(index);
      return response;
    }));
    assert.ok(finished.indexOf(1) < finished.indexOf(0));
    expectAllowed(responses[0], ADMIN_ID, 'ADMIN', 'admin');
    expectAllowed(responses[1], CAFE_ID, 'CAFE_STAFF', 'cafe');
    assert.notEqual(responses[0].observation.user, responses[1].observation.user);
    expectDenied(responses[2], 401, invalid);
    expectDenied(responses[3], 401, invalid);
    expectDenied(responses[4], 403, forbidden);
    expectDenied(responses[5], 403, forbidden);
    expectDenied(responses[6], 503, unavailable);
    expectDenied(responses[7], 401, invalid);
    expectDenied(responses[8], 401, invalid);
    expectDenied(responses[9], 503, unavailable);
    expectDenied(responses[10], 503, unavailable);
    assert.equal(cancellation.size, 2);
    pending.resolve(false);
    await delay(0);
    expectDenied(responses[9], 503, unavailable);
    expectDenied(responses[10], 503, unavailable);
  } finally { pending.resolve(false); app.locals.staffAuthorization = originalDependencies; }
});

test('synthetic Booking router protects all six route shapes and GET/HEAD ordering', { timeout: 6000 }, async () => {
  const prefix = `${root}/booking`;
  try {
    for (const [route, label] of bookingRoutes) {
      const path = prefix + (route === '/:bookingId' ? '/fixture-booking' : route);
      app.locals.staffAuthorization = originalDependencies;
      expectAllowed(await request({ path, authorization: bearer(adminToken) }), ADMIN_ID, 'ADMIN', label);
      for (const [token, code] of [[undefined, required], [cafeToken, invalid], [customerToken, invalid], [revokedToken, invalid],
        [compact('null'), invalid], [duplicatePayloadToken, invalid], [compact(claims({ exp: NOW })), invalid]]) {
        expectDenied(await request({ path, authorization: token && bearer(token) }), 401, code);
      }
      let cancelled = 0;
      app.locals.staffAuthorization = { ...originalDependencies, deadlines: { revocationMs: 20 },
        revocationRepository: { isRevoked: (digest, ctx) => new Promise(resolve => {
          ctx.signal.addEventListener('abort', () => { cancelled++; resolve(false); }, { once: true });
        }) } };
      expectDenied(await request({ path, authorization: bearer(adminToken) }), 503, unavailable);
      assert.equal(cancelled, 1);
      app.locals.staffAuthorization = undefined;
      expectDenied(await request({ path, authorization: bearer(adminToken) }), 503, unavailable);
    }
    app.locals.staffAuthorization = originalDependencies;
    expectAllowed(await request({ path: `${prefix}/calendar`, authorization: bearer(adminToken), method: 'HEAD' }), ADMIN_ID, 'ADMIN', 'calendar', true);
    const head = await request({ path: `${prefix}/export.csv`, method: 'HEAD' });
    assert.equal(head.status, 401);
    assert.equal(head.data, '');
    assert.equal(head.observation.calls, 0);
    assert.equal(head.headers['www-authenticate'], 'Bearer');
    expectDenied(await request({ path: `${prefix}/summary`, method: 'OPTIONS' }), 401, required);
    app.locals.staffAuthorization = undefined;
    expectDenied(await request({ path: `${prefix}/summary`, authorization: bearer(adminToken) }), 503, unavailable);
    app.locals.staffAuthorization = { ...originalDependencies, identityRepository: { async findEligibleStaff() { throw repositoryError; } } };
    expectDenied(await request({ path: `${prefix}/export/preview`, authorization: bearer(adminToken) }), 503, unavailable);
  } finally { app.locals.staffAuthorization = originalDependencies; }
});
