const assert = require('node:assert/strict');
const { createHash, createHmac } = require('node:crypto');
const { EventEmitter, getEventListeners } = require('node:events');
const { test, after } = require('node:test');
const { setTimeout: delay } = require('node:timers/promises');
const { isolate, NOW, ADMIN_ID, CAFE_ID, KEY, OTHER_KEY, claims, compact, cafeClaims, identity, encode, deferred } = require('./staffQualificationSupport.cjs');

const isolation = isolate();
after(() => {
  console.info('offline qualification isolation', JSON.stringify(isolation.stats));
  isolation.finish();
});
const jwt = require('jsonwebtoken');
const admin = require('../src/modules/staff/middleware/requireAdminAuth');
const cafe = require('../src/modules/staff/middleware/requireCafeStaffAuth');
const { createStaffIdentityRepository } = require('../src/modules/staff/repositories/staffIdentityRepository');

function invoke(token, { guard = admin, config, reqFields, revoked = () => false, lookup = id => identity(id) } = {}) {
  const seen = [], headers = {}, responses = [];
  const dependencies = {
    signingKey: KEY, now: () => NOW,
    revocationRepository: { isRevoked(digest, context) { seen.push(['revocation', digest]); return revoked(digest, context); } },
    identityRepository: { findEligibleStaff(id, context) { seen.push(['identity', id]); return lookup(id, context); } },
    ...config,
  };
  const req = { app: { locals: { staffAuthorization: dependencies } }, headers: { authorization: `Bearer ${token}` }, ...reqFields };
  const reply = { next: 0, seen, headers, responses, req };
  const res = Object.assign(new EventEmitter(), {
    set(name, value) { headers[name] = value; return this; }, status(code) { reply.status = code; return this; },
    json(body) { responses.push(body); return this; },
  });
  return { dependencies, reply, res, completion: guard(req, res, () => { reply.next++; }).then(() => reply) };
}

function deny(reply, status, code = status === 401 ? 'STAFF_AUTH_INVALID' : status === 403 ? 'STAFF_ACCESS_DENIED' : 'STAFF_AUTH_UNAVAILABLE') {
  assert.equal(reply.status, status);
  assert.equal(reply.next, 0);
  assert.equal(reply.responses.length, 1);
  assert.equal(reply.responses[0].data.code, code);
  assert.equal(reply.headers['Cache-Control'], 'no-store');
  assert.equal(reply.headers['WWW-Authenticate'], status === 401 ? 'Bearer' : undefined);
  assert.equal(reply.req.user, undefined);
}

function allow(reply, id = ADMIN_ID, role = 'ADMIN') {
  assert.equal(reply.next, 1);
  assert.equal(reply.responses.length, 0);
  assert.deepEqual(reply.req.user, { id, userId: id, userType: 'STAFF', role });
}

function noncanonicalSignature(token) {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
  const last = alphabet.indexOf(token.at(-1));
  const alternate = token.slice(0,-1) + alphabet[last + 1];
  assert.deepEqual(Buffer.from(alternate.split('.')[2], 'base64url'), Buffer.from(token.split('.')[2], 'base64url'));
  return alternate;
}

test('QJ01–QJ02 independently HMAC-signed portal credentials bind to distinct guards', async () => {
  allow(await invoke(compact()).completion);
  allow(await invoke(compact(cafeClaims()), { guard: cafe, lookup: id => identity(id, 'CAFE_STAFF') }).completion, CAFE_ID, 'CAFE_STAFF');
});

test('QJ03–QJ28 adversarial JWT representations and claim matrix', async () => {
  const [head, payload, signature] = compact().split('.');
  const variants = [
    ['QJ03 changed payload', `${head}.${encode(JSON.stringify(claims({ jti: 'changed' })))}.${signature}`],
    ['QJ04 changed signature', `${head}.${payload}.${signature[0] === 'a' ? 'b' : 'a'}${signature.slice(1)}`],
    ['QJ05 unsigned', compact(claims(), { protectedHeader: { alg: 'none' }, mac: null })],
    ['QJ06 HS512', compact(claims(), { protectedHeader: { alg: 'HS512' }, mac: 'sha512' })],
    ['QJ07 asymmetric header', compact(claims(), { protectedHeader: { alg: 'RS256' } })],
    ['QJ08 structure', compact(claims(), { protectedHeader: ['HS256'] })],
    ['QJ09 bad header JSON', compact(claims(), { protectedHeader: '{' })],
    ['QJ10 bad payload JSON', compact('{')],
    ['QJ11 array', compact('[]')], ['QJ11 scalar', compact('42')], ['QJ11 string', compact('"claim"')],
    ['QJ12 segments', `${head}.${signature}`], ['QJ13 noncanonical', noncanonicalSignature(compact())],
    ['QJ14 padded', `${compact()}=`],
    ['QJ15 oversized header', compact(claims(), { protectedHeader: { alg: 'HS256', kid: 'a'.repeat(4200) } })],
    ['QJ15 oversized payload', compact(claims({ extra: 'a'.repeat(4200) }))],
    ...Object.keys(claims()).map(key => [`QJ16 missing ${key}`, compact(claims({ [key]: undefined }))]),
    ...Object.entries({ iss: 'other', aud: 'fitpod-cafe', purpose: 'other', userType: 'CUSTOMER', role: 'CAFE_STAFF' })
      .map(([key,value]) => [`QJ17/18/21/22/23 ${key}`, compact(claims({ [key]: value }))]),
    ['QJ19 audience array', compact(claims({ aud: ['fitpod-admin'] }))],
    ['QJ20 dual audiences', compact(claims({ aud: ['fitpod-admin', 'fitpod-cafe'] }))],
    ['QJ24 unexpected role', compact(claims({ role: 'SUPER' }))],
    ['QJ25 wrong key', compact(claims(), { key: OTHER_KEY })],
    ['QJ26 customer-signed staff shape', compact(claims(), { key: OTHER_KEY })],
    ['QJ27 staff-signed customer shape', compact({ userId: ADMIN_ID, userType: 'CUSTOMER', exp: NOW + 30 })],
    ['QJ28 legacy staff', compact({ userId: ADMIN_ID, userType: 'STAFF', role: 'ADMIN', exp: NOW + 30 })],
  ];
  for (const [label, token] of variants) {
    const reply = await invoke(token).completion;
    assert.equal(reply.status, 401, label);
    deny(reply, 401);
    assert.deepEqual(reply.seen, [], label);
  }
});

test('QJ11 null JSON payload must be classified as invalid credentials', async () => {
  const reply = await invoke(compact('null')).completion;
  assert.deepEqual(reply.seen, []);
  assert.equal(reply.next, 0);
  deny(reply, 401);
});

test('QJ29–QJ30/QK15 key-selection metadata is ignored and causes no network access', async () => {
  const protectedHeader = { alg: 'HS256', kid: 'fixture', jku: 'https://keys.example.invalid/jwks', x5u: 'https://keys.example.invalid/cert' };
  allow(await invoke(compact(claims(), { protectedHeader })).completion);
  deny(await invoke(compact(claims(), { protectedHeader, key: OTHER_KEY })).completion, 401);
});

test('D01–D15/D33–D35 duplicate properties fail in either order even when both values look valid', async () => {
  const values = { userId: 'invalid', userType: 'CUSTOMER', role: 'CAFE_STAFF', iss: 'other', aud: 'fitpod-cafe',
    purpose: 'other', jti: '', iat: NOW + 1, exp: NOW, nbf: NOW + 1, extra: null };
  const alternatives = { userId: CAFE_ID, userType: 'CUSTOMER', role: 'CAFE_STAFF', iss: 'alternate', aud: 'fitpod-cafe',
    purpose: 'other-access', jti: 'another-id', iat: NOW - 1, exp: NOW + 59, nbf: NOW - 1, extra: 'another' };
  const verified = claims({ nbf: NOW, extra: 'synthetic' });
  function duplicateCases(object, field, invalid, alternate) {
    const full = JSON.stringify(object);
    const pair = value => `${JSON.stringify(field)}:${JSON.stringify(value)}`;
    return [`{${pair(invalid)},${full.slice(1)}`, `${full.slice(0,-1)},${pair(invalid)}}`,
      `${full.slice(0,-1)},${pair(object[field])}}`, `${full.slice(0,-1)},${pair(alternate)}}`];
  }
  for (const [field, invalid] of Object.entries(values)) {
    for (const json of duplicateCases(verified, field, invalid, alternatives[field])) {
      const reply = await invoke(compact(json)).completion;
      deny(reply, 401);
      assert.deepEqual(reply.seen, []);
    }
  }
  const header = { alg: 'HS256', typ: 'JWT', kid: 'fixture', extra: 'synthetic' };
  for (const [field, invalid, alternate] of [['alg','none','HS384'], ['typ',null,'JWT+fixture'],
    ['kid',null,'key-two'], ['extra',null,'value-two']]) {
    for (const protectedHeader of duplicateCases(header, field, invalid, alternate)) {
      const reply = await invoke(compact(verified, { protectedHeader })).completion;
      deny(reply, 401);
      assert.deepEqual(reply.seen, []);
    }
  }
  const badSignature = compact(`{"aud":"fitpod-cafe",${JSON.stringify(verified).slice(1)}`, { key: OTHER_KEY });
  deny(await invoke(badSignature).completion, 401);
  allow(await invoke(compact(verified, { protectedHeader: header })).completion);
});

test('R01–R15 and D16–D36 object shape, nested keys, decoding, size and depth', async () => {
  const rest = JSON.stringify(claims()).slice(1);
  const nested = depth => '['.repeat(depth - 1) + '0' + ']'.repeat(depth - 1);
  const invalid = [
    'null', '[]', '"scalar"', '1', 'true', '{',
    `{"\\u0072ole":"ADMIN",${rest}`, `{"\\u0061ud":"fitpod-admin",${rest}`,
    `{"extra":{"x":0,"x":0},${rest}`, `{"extra":[{"x":0,"x":1}],${rest}`,
    `{"extra":{"x\\"":0,"x\\u0022":1},${rest}`, `{"extra":{"x\\\\":0,"x\\u005c":1},${rest}`,
    `{"extra":"\\u12xx",${rest}`, `{"extra":{"x":0,},${rest}`, `{${rest}false`, `{"extra":[},${rest}`,
    `{"extra":${nested(33)},${rest}`, `{"__proto__":{},"__proto__":{},${rest}`,
  ];
  for (const json of invalid) {
    const reply = await invoke(compact(json)).completion;
    deny(reply, 401);
    assert.deepEqual(reply.seen, []);
  }
  for (const extra of [`"extra":[{"x":0},{"x":1}]`, `"extra":[0,0,"role","role"]`,
    '"extra":"{\\"role\\":\\"ADMIN\\",\\"role\\":\\"ADMIN\\"}"',
    '"extra":{"x\\\\":0,"x\\"":1}', `"extra":${nested(32)}`,
    '"__proto__":{"staffAuthorization":{"role":"untrusted"}},"constructor":{},"prototype":{}']) {
    allow(await invoke(compact(`{${extra},${rest}`)).completion);
  }
  assert.equal(Object.prototype.staffAuthorization, undefined);
  assert.equal({}.role, undefined);
  const [head, payload] = compact().split('.');
  const utf8 = Buffer.concat([Buffer.from('{"x":"'), Buffer.from([0xc3, 0x28]), Buffer.from('"}')]).toString('base64url');
  for (const input of [`${head}.${utf8}`, `${utf8}.${payload}`]) {
    const signature = createHmac('sha256', KEY).update(input).digest('base64url');
    const reply = await invoke(`${input}.${signature}`).completion;
    deny(reply, 401);
    assert.deepEqual(reply.seen, []);
  }
  for (const protectedHeader of ['null', '[]', '"header"', 'true', '7', '{', '{"alg":"HS256","k":0,"\\u006b":1}']) {
    deny(await invoke(compact(claims(), { protectedHeader })).completion, 401);
  }
  deny(await invoke(compact(null)).completion, 401);
  deny(await invoke(compact('{'), { config: { signingKey: undefined } }).completion, 401);
  deny(await invoke(compact(), { config: { signingKey: undefined } }).completion, 503);
});

test('strict JWT JSON differential corpus: 48 unique-property object pairs agree with JSON.parse', async () => {
  const forms = ['{}', '[]', '[null,true,false,{"x":"\\u0000\\\\\\\""}]', '{"é":-12.0e-2,"e\\u0301":1E+2}',
    '{"nested":[{"same":1},{"same":2}]}', '{"empty":{},"value":1e300}'];
  const spaces = ['', ' ', '\t', '\r\n'];
  let count = 0;
  for (const extra of forms) for (const gap of spaces) for (const extraFirst of [false,true]) {
    const entries = Object.entries(claims()).map(([key,value]) => `${JSON.stringify(key)}${gap}:${gap}${JSON.stringify(value)}`);
    const extraEntry = `"extra"${gap}:${gap}${extra}`;
    if (extraFirst) entries.unshift(extraEntry); else entries.push(extraEntry);
    const payload = `${gap}{${gap}${entries.join(`,${gap}`)}${gap}}${gap}`;
    const protectedHeader = `${gap}{"typ":"JWT",${gap}"alg":"HS256","métadata":${extra}}${gap}`;
    assert.equal(JSON.parse(payload).userId, ADMIN_ID);
    assert.equal(JSON.parse(protectedHeader).alg, 'HS256');
    allow(await invoke(compact(payload, { protectedHeader })).completion);
    count++;
  }
  assert.equal(count, 48);
});

test('QT01–QT20 exact lifetime, NumericDates, nbf and clock boundaries', async () => {
  const cases = [
    [{ exp: NOW }, 401], [{ exp: NOW - 1 }, 401], [{ exp: NOW + 1 }, 200], [{ iat: NOW }, 200],
    [{ iat: NOW + 1 }, 401], [{ exp: NOW + 3, iat: NOW + 3 }, 401], [{ exp: NOW + 2, iat: NOW + 3 }, 401],
    [{ exp: NOW + 898 }, 200], [{ exp: NOW + 899 }, 401], [{ iat: -1 }, 401], [{ iat: NOW - 0.25 }, 401],
    [{ exp: `${NOW + 20}` }, 401], [{ exp: null }, 401], [{ exp: 1e100 }, 401], [{ iat: 9007199254740992 }, 401],
    [{ nbf: NOW }, 200], [{ nbf: NOW + 1 }, 401], [{ nbf: null }, 401], [{ nbf: NOW - 0.1 }, 401],
  ];
  for (const [timeClaims, expected] of cases) {
    const reply = await invoke(compact(claims(timeClaims))).completion;
    if (expected === 200) allow(reply); else deny(reply, expected);
  }
  for (const now of [null, () => 0, () => NaN, () => Infinity, () => 2.5, () => { throw new Error('fixture clock'); }]) {
    deny(await invoke(compact(), { config: { now } }).completion, 503);
  }
});

test('UUID canonicalization and token identifier bounds', async () => {
  for (const userId of [ADMIN_ID, ADMIN_ID.toUpperCase(), ADMIN_ID.replace('abcdef', 'AbCdEf')]) {
    const reply = await invoke(compact(claims({ userId }))).completion;
    allow(reply);
    assert.deepEqual(reply.seen[1], ['identity', ADMIN_ID]);
  }
  for (const userId of ['broken', '', 4, ` ${ADMIN_ID}`, `${ADMIN_ID} `, ADMIN_ID.replace('a', 'à'), "' OR 'x' = 'x"]) {
    const reply = await invoke(compact(claims({ userId }))).completion;
    deny(reply, 401);
    assert.deepEqual(reply.seen, []);
  }
  for (const jti of ['k', 'a'.repeat(128), ADMIN_ID]) allow(await invoke(compact(claims({ jti }))).completion);
  for (const jti of ['a'.repeat(129), '', 4, 'a b', 'ű', 'a.b']) deny(await invoke(compact(claims({ jti }))).completion, 401);
  deny(await invoke(compact(), { lookup: () => identity(CAFE_ID) }).completion, 503);
});

test('QK01–QK08/QK16 key types and missing trusted composition fail closed', async () => {
  allow(await invoke(compact()).completion);
  for (const signingKey of [undefined, null, Buffer.alloc(0), Buffer.alloc(31), 'x'.repeat(32), {}, new Uint8Array(32)]) {
    const reply = await invoke(compact(), { config: { signingKey } }).completion;
    deny(reply, 503);
    assert.deepEqual(reply.seen, []);
  }
  for (const app of [undefined, {}, { locals: {} }, { locals: { staffAuthorization: 'invalid' } }]) {
    deny(await invoke(compact(), { reqFields: { app } }).completion, 503);
  }
  for (const config of [{ revocationRepository: null }, { revocationRepository: { isRevoked: 1 } },
    { identityRepository: null }, { identityRepository: { findEligibleStaff: 'invalid' } }]) {
    deny(await invoke(compact(), { config }).completion, 503);
  }
});

test('QK09–QK14 key separation simulation and trusted configuration mutation characterization', async () => {
  const token = compact();
  const legacySignatureCheck = (credential, key) => jwt.verify(credential, key, { clockTimestamp: NOW });
  assert.throws(() => legacySignatureCheck(token, OTHER_KEY), jwt.JsonWebTokenError);
  assert.equal(legacySignatureCheck(token, KEY).userType, 'STAFF');
  deny(await invoke(compact(claims(), { key: OTHER_KEY })).completion, 401);
  allow(await invoke(compact(claims(), { key: OTHER_KEY }), { config: { signingKey: OTHER_KEY } }).completion);
  const mutableKey = Buffer.from(KEY);
  const gate = deferred();
  const pending = invoke(token, { config: { signingKey: mutableKey }, revoked: () => gate.promise });
  mutableKey[0] ^= 1;
  deny(await invoke(token, { config: { signingKey: mutableKey } }).completion, 401);
  pending.dependencies.signingKey = OTHER_KEY;
  gate.resolve(false);
  allow(await pending.completion);
  allow(await invoke(compact(claims(), { key: OTHER_KEY }), { config: { signingKey: OTHER_KEY } }).completion);
  deny(await invoke(token, { config: { signingKey: OTHER_KEY } }).completion, 401);
});

test('QR01–QR20 revocation order, result shapes, failure, digest and fresh state', async () => {
  const token = compact();
  const digest = createHash('sha256').update(token).digest('hex');
  let isRevoked = false;
  const revoked = received => { assert.equal(received, digest); return isRevoked; };
  const accepted = await invoke(token, { revoked }).completion;
  allow(accepted);
  assert.deepEqual(accepted.seen, [['revocation', digest], ['identity', ADMIN_ID]]);
  isRevoked = true;
  const denied = await invoke(token, { revoked }).completion;
  deny(denied, 401);
  assert.deepEqual(denied.seen, [['revocation', digest]]);
  const alias = await invoke(noncanonicalSignature(token), { revoked }).completion;
  deny(alias, 401);
  assert.deepEqual(alias.seen, []);
  deny(await invoke(compact(cafeClaims()), { guard: cafe, revoked: () => true }).completion, 401);
  for (const value of [undefined, null, 'false', 0, {}]) deny(await invoke(token, { revoked: () => value }).completion, 503);
  for (const failure of [() => { throw new Error('fixture'); }, async () => { throw new Error('fixture'); }]) {
    const reply = await invoke(token, { revoked: failure }).completion;
    deny(reply, 503);
    assert.equal(JSON.stringify(reply.responses).includes(token), false);
    assert.equal(JSON.stringify(reply.responses).includes(digest), false);
    assert.equal(reply.seen.length, 1);
  }
});

test('E02–E04/E09–E10: expiry at grant is rejected; revocation, role and suspension retain snapshot boundaries', { timeout: 1000 }, async () => {
  let currentTime = NOW;
  for (const dependency of ['revoked', 'lookup']) {
    currentTime = NOW;
    const blocked = deferred();
    const reached = deferred();
    const updated = invoke(compact(claims({ exp: NOW + 1 })), { config: { now: () => currentTime },
      [dependency]: () => { reached.resolve(); return blocked.promise; } });
    await reached.promise;
    currentTime++;
    blocked.resolve(dependency === 'revoked' ? false : identity());
    deny(await updated.completion, 401);
  }
  let revoked = false;
  let account = identity();
  const hold = deferred();
  const read = deferred();
  const token = compact();
  const first = invoke(token, { revoked: () => revoked, lookup: async () => { const snapshot = account; read.resolve(); await hold.promise; return snapshot; } });
  await read.promise;
  revoked = true;
  account = identity(ADMIN_ID, 'CAFE_STAFF');
  hold.resolve();
  allow(await first.completion);
  deny(await invoke(token, { revoked: () => revoked, lookup: () => account }).completion, 401);
  revoked = false;
  deny(await invoke(token, { lookup: () => account }).completion, 403);
  account = null;
  deny(await invoke(token, { lookup: () => account }).completion, 403);

  let active = true;
  const readWhileActive = deferred();
  const release = deferred();
  const suspendedInFlight = invoke(token, { lookup: async () => {
    const selected = active ? identity() : null;
    readWhileActive.resolve();
    await release.promise;
    return selected;
  } });
  await readWhileActive.promise;
  active = false;
  try {
    deny(await invoke(token, { lookup: () => active ? identity() : null }).completion, 403);
  } finally {
    release.resolve();
    allow(await suspendedInFlight.completion);
  }
});

test('T02–T05/T19–T20/T24/T26–T28: pending dependencies time out and late fulfillment stays inert', { timeout: 1000 }, async () => {
  for (const dependency of ['revoked', 'lookup']) {
    const wait = deferred();
    let context;
    let cancelled = 0;
    const attempt = invoke(compact(), { config: { deadlines: { revocationMs: 20, identityMs: 20 } },
      [dependency]: (value, pending) => {
        context = pending;
        context.signal.addEventListener('abort', () => { cancelled++; }, { once: true });
        return wait.promise; // Ignore cancellation and settle late on purpose.
      } });
    try {
      deny(await attempt.completion, 503);
      assert.ok(context.remainingMs > 0 && context.remainingMs <= 20);
      assert.equal(cancelled, 1);
      assert.equal(attempt.res.listenerCount('close'), 0);
      assert.equal(getEventListeners(context.signal, 'abort').length, 0);
      if (dependency === 'revoked') assert.equal(attempt.reply.seen.length, 1);
    } finally {
      wait.resolve(dependency === 'revoked' ? false : identity());
    }
    await delay(0);
    deny(attempt.reply, 503);
  }
});

test('E01/E05–E08/E11–E15: final verified expiry, clock failures, and isolated portal clocks', async () => {
  for (const [guard, tokenClaims, role, id] of [[admin, claims, 'ADMIN', ADMIN_ID], [cafe, cafeClaims, 'CAFE_STAFF', CAFE_ID]]) {
    let wall = NOW;
    for (const final of [NOW, NOW + 1]) {
      wall = NOW;
      const result = await invoke(compact(tokenClaims({ exp: NOW + 1 })), {
        guard, config: { now: () => wall }, reqFields: { body: { exp: NOW + 100 }, query: { exp: NOW + 100 } },
        lookup: () => { wall = final; return identity(id, role); },
      }).completion;
      if (final === NOW) allow(result, id, role); else deny(result, 401);
    }
  }
  for (const read of [() => NaN, () => { throw Error('broken clock'); }]) {
    let reads = 0;
    const result = await invoke(compact(), { config: { now: () => ++reads === 1 ? NOW : read() } }).completion;
    deny(result, 503);
  }
  deny(await invoke(compact(claims({ exp: NOW }))).completion, 401);
  const [expired, allowed] = await Promise.all([
    invoke(compact(claims({ exp: NOW + 1 })), { config: { now: (() => { let reads = 0; return () => NOW + reads++; })() } }).completion,
    invoke(compact(cafeClaims({ exp: NOW + 1 })), { guard: cafe, lookup: () => identity(CAFE_ID, 'CAFE_STAFF') }).completion,
  ]);
  deny(expired, 401);
  allow(allowed, CAFE_ID, 'CAFE_STAFF');
});

test('T06–T09/T25: late fulfillment and rejection never grant or send a second response', { timeout: 1000 }, async () => {
  for (const stage of ['revoked', 'lookup']) for (const fail of [false,true]) {
    let finish;
    const pending = new Promise((resolve, reject) => { finish = () => fail ? reject(Error('late fixture')) : resolve(stage === 'revoked' ? false : identity()); });
    const attempt = invoke(compact(), { config: { deadlines: { revocationMs: 15, identityMs: 15 } }, [stage]: () => pending });
    deny(await attempt.completion, 503);
    finish();
    await delay(0);
    deny(attempt.reply, 503);
    assert.equal(attempt.res.listenerCount('close'), 0);
    assert.equal(attempt.reply.seen.length, stage === 'revoked' ? 1 : 2);
  }
});

test('T10–T15/T33–T35: monotonic equality, total budget, delayed timers, rollback and clock faults', async () => {
  for (const [stage, budgets, elapsed, expectedCalls] of [
    ['revoked', { totalMs: 10, revocationMs: 20 }, 10, 1],
    ['revoked', { totalMs: 50, revocationMs: 10 }, 11, 1],
    ['lookup', { totalMs: 10, identityMs: 100 }, 10, 2],
  ]) {
    let clock = 0;
    let wall = NOW;
    const attempt = invoke(compact(), { config: { deadlines: budgets, monotonicNow: () => clock, now: () => wall },
      [stage]: (value, context) => {
        assert.ok(context.remainingMs <= 10);
        clock = elapsed; // Fulfill before the timer callback despite the elapsed budget.
        wall--;
        return stage === 'revoked' ? false : identity();
      } });
    deny(await attempt.completion, 503);
    assert.equal(attempt.reply.seen.length, expectedCalls);
  }
  let clock = 0;
  const lookup = await invoke(compact(), { config: { deadlines: { totalMs: 10 }, monotonicNow: () => clock },
    revoked: () => { clock = 7; return false; }, lookup: (value, ctx) => {
      assert.equal(ctx.remainingMs, 3);
      clock = 10;
      return identity();
    } }).completion;
  deny(lookup, 503);
  for (const monotonicNow of [() => NaN, () => Infinity, () => '0', () => -1,
    () => { throw Error('clock'); }, (() => { let read = 5; return () => read--; })()]) {
    deny(await invoke(compact(), { config: { monotonicNow } }).completion, 503);
  }
  let monotonic = 0;
  const headers = {};
  Object.defineProperty(headers, 'authorization', { get() { monotonic = 10; return `Bearer ${compact()}`; } });
  const parsed = await invoke(compact(), { config: { deadlines: { totalMs: 10 }, monotonicNow: () => monotonic }, reqFields: { headers } }).completion;
  deny(parsed, 503);
  assert.deepEqual(parsed.seen, []);
  let wallRead = false;
  const verified = await invoke(compact(), { config: { deadlines: { totalMs: 10 }, monotonicNow: () => wallRead ? 10 : 0,
    now: () => { wallRead = true; return NOW; } } }).completion;
  deny(verified, 503);
  assert.deepEqual(verified.seen, []);
});

test('T12/T14/T16–T18/T21–T23: no new work after total deadline and clean timer settlement', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  for (const deadlines of [null, [], new Date(), { totalMs: '10' }, { totalMs: 0 }, { identityMs: -1 },
    { revocationMs: Infinity }, { identityMs: NaN }, { totalMs: 10001 }, { totalMs: 2.5 }, { totalMs: undefined }, { irrelevantMs: 25 }]) {
    const failed = await invoke(compact(), { config: { deadlines } }).completion;
    deny(failed, 503);
    assert.deepEqual(failed.seen, []);
  }
  const captures = [];
  const success = invoke(compact(), { config: { monotonicNow: () => 0 },
    reqFields: { body: { deadlines: { totalMs: 0 } }, query: { identityMs: 0 }, cookies: { revocationMs: 0 } },
    revoked: (value, ctx) => { captures.push(ctx); return false; },
    lookup: (id, ctx) => { captures.push(ctx); return identity(id); } });
  allow(await success.completion);
  assert.deepEqual(captures.map(ctx => ctx.remainingMs), [1000, 1500]);
  const malformed = invoke('bad');
  deny(await malformed.completion, 401);
  const rejected = invoke(compact(), { revoked: async () => { throw Error('fixture'); } });
  deny(await rejected.completion, 503);
  t.mock.timers.tick(10000);
  assert.ok(captures.every(ctx => !ctx.signal.aborted && getEventListeners(ctx.signal, 'abort').length === 0));
  assert.ok([success, malformed, rejected].every(run => run.res.listenerCount('close') === 0));

  // The revocation stage completes under budget, then the next total check lands at equality.
  let returned = false;
  let afterReads = 0;
  const equality = await invoke(compact(), { config: { deadlines: { totalMs: 10 }, monotonicNow: () => !returned ? 0 : ++afterReads === 1 ? 9 : 10 },
    revoked: () => { returned = true; return false; } }).completion;
  deny(equality, 503);
  assert.equal(equality.seen.length, 1);
});

test('T21–T24: owned timers and abort and response listeners are removed on all outcomes', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const schedule = globalThis.setTimeout;
  const clear = globalThis.clearTimeout;
  const pendingTimers = new Set();
  t.mock.method(globalThis, 'setTimeout', function (callback, ms) {
    let timer;
    timer = schedule(() => { pendingTimers.delete(timer); callback(); }, ms);
    pendingTimers.add(timer);
    return timer;
  });
  t.mock.method(globalThis, 'clearTimeout', timer => { pendingTimers.delete(timer); clear(timer); });

  const ready = deferred();
  const held = deferred();
  const contexts = [];
  const capture = ctx => { contexts.push(ctx); };
  for (const [token, revoked, status] of [[compact(), (value, ctx) => { capture(ctx); return false; }, 200],
    ['malformed', undefined, 401], [compact(), (value, ctx) => { capture(ctx); throw Error('fixture'); }, 503]]) {
    const attempt = invoke(token, { revoked });
    const reply = await attempt.completion;
    if (status === 200) allow(reply); else deny(reply, status);
    assert.equal(pendingTimers.size, 0);
    assert.equal(attempt.res.listenerCount('close'), 0);
  }
  const timed = invoke(compact(), { config: { deadlines: { revocationMs: 20 }, monotonicNow: () => 0 },
    revoked: (value, ctx) => { capture(ctx); ready.resolve(); return held.promise; } });
  try {
    await ready.promise;
    assert.equal(pendingTimers.size, 1);
    t.mock.timers.tick(20);
    deny(await timed.completion, 503);
    assert.equal(pendingTimers.size, 0);
    assert.equal(timed.res.listenerCount('close'), 0);
    assert.ok(contexts.every(ctx => getEventListeners(ctx.signal, 'abort').length === 0));
  } finally { held.resolve(false); }
});

test('QI03–QI25 current account projection, transitions and integrity failure', async () => {
  const token = compact();
  let state = { ...identity(), status: 'ACTIVE', deleted: false, profile: true };
  const lookup = () => state?.status === 'ACTIVE' && !state.deleted && state.user_type === 'STAFF'
    && state.profile && state.role ? state : null;
  allow(await invoke(token, { lookup }).completion);
  const eligible = state;
  for (const change of [null, { status: 'SUSPENDED' }, { status: 'UNKNOWN' }, { deleted: true },
    { user_type: 'CUSTOMER' }, { profile: false }, { role: null }, { role: 'CAFE_STAFF' }]) {
    state = change && { ...eligible, ...change };
    deny(await invoke(token, { lookup }).completion, 403);
  }
  for (const malformed of [undefined, [], [identity(), identity()], {}, identity(CAFE_ID), identity(ADMIN_ID, 'UNKNOWN')]) {
    deny(await invoke(token, { lookup: () => malformed }).completion, 503);
  }
  for (const fail of [() => { throw Error('fixture'); }, async () => { throw Error('fixture'); }]) {
    deny(await invoke(token, { lookup: fail }).completion, 503);
  }
});

test('adapter qualification: exact read-only projection, parameters and strict result shapes', async () => {
  const token = compact();
  const hash = createHash('sha256').update(token).digest('hex');
  const seen = [];
  const repo = createStaffIdentityRepository((sql, binds) => {
    seen.push({ sql, binds });
    return seen.length === 1 ? { rows: [{ revoked: false }], rowCount: 1 } : { rows: [identity()], rowCount: 1 };
  });
  allow(await invoke(token, { config: { revocationRepository: repo, identityRepository: repo } }).completion);
  assert.deepEqual(seen.map(x => x.binds), [[hash], [ADMIN_ID]]);
  assert.match(seen[0].sql, /public\.revoked_auth_sessions\s+WHERE token_hash = \$1 AND expires_at > CURRENT_TIMESTAMP/);
  assert.match(seen[1].sql, /SELECT u\.id, u\.user_type, r\.name AS role\s+FROM public\.users AS u\s+JOIN public\.staff_profiles AS sp ON sp\.user_id = u\.id\s+JOIN public\.roles AS r ON r\.id = sp\.role_id\s+WHERE u\.id = \$1::uuid\s+AND u\.user_type = 'STAFF'\s+AND u\.account_status = 'ACTIVE'\s+AND u\.deleted_at IS NULL AND \(r\.name <> 'ADMIN' OR NOT EXISTS \(\s+SELECT FROM public\.roles WHERE name = 'SUPER_ADMIN'\s+\)\)\s*$/);
  const results = [undefined, null, {}, { rows: {} }, { rows: [] }, { rows: [], rowCount: '0' },
    { rows: [], rowCount: 1 }, { rows: [identity(), identity()], rowCount: 2 }, { rows: [null], rowCount: 1 }];
  for (const result of results) {
    const adapter = createStaffIdentityRepository(() => result);
    await assert.rejects(adapter.findEligibleStaff(ADMIN_ID));
    await assert.rejects(adapter.isRevoked(hash));
  }
  assert.equal(await createStaffIdentityRepository(() => ({ rows: [], rowCount: 0 })).findEligibleStaff(ADMIN_ID), null);
  for (const query of [() => { throw Error('fixture'); }, async () => { throw Error('fixture'); }]) {
    await assert.rejects(createStaffIdentityRepository(query).findEligibleStaff(ADMIN_ID), /fixture/);
    await assert.rejects(createStaffIdentityRepository(query).isRevoked(hash), /fixture/);
  }
});
