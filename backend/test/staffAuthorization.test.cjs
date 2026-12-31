const assert = require('node:assert/strict');
const { createHash, createHmac, generateKeyPairSync, randomBytes } = require('node:crypto');
const Module = require('node:module');
const net = require('node:net');
const tls = require('node:tls');
const { test, after } = require('node:test');

// Install tripwires before importing any application code, including the defaults.
const load = Module._load;
const connect = net.Socket.prototype.connect;
const listen = net.Server.prototype.listen;
const tlsConnect = tls.connect;
const fetch = globalThis.fetch;
let isolationViolations = 0;
function blocked() {
  isolationViolations++;
  throw new Error('Unexpected database, startup, or network access');
}
Module._load = function (request, ...args) {
  if (/^(?:pg(?:-native|-pool)?|dotenv|node-cron)(?:$|[\\/])/.test(request)
    || /(?:^|[\\/])(?:db|app|server)(?:\.js)?$/.test(request)) blocked();
  return load.call(this, request, ...args);
};
net.Socket.prototype.connect = net.Server.prototype.listen = tls.connect = globalThis.fetch = blocked;
after(() => {
  Module._load = load;
  net.Socket.prototype.connect = connect;
  net.Server.prototype.listen = listen;
  tls.connect = tlsConnect;
  globalThis.fetch = fetch;
  assert.equal(isolationViolations, 0);
});

const jwt = require('jsonwebtoken');
const requireAdminAuth = require('../src/modules/staff/middleware/requireAdminAuth');
const requireCafeStaffAuth = require('../src/modules/staff/middleware/requireCafeStaffAuth');
const { createStaffIdentityRepository } = require('../src/modules/staff/repositories/staffIdentityRepository');

const NOW = 1_800_000_000;
const ID = '11111111-1111-4111-8111-111111111111';
const OTHER_ID = '22222222-2222-4222-8222-222222222222';
const KEY = randomBytes(32);
const OTHER_KEY = randomBytes(32);
const CUSTOMER_KEY = randomBytes(32);
const ADMIN = { guard: requireAdminAuth, aud: 'fitpod-admin', role: 'ADMIN' };
const CAFE = { guard: requireCafeStaffAuth, aud: 'fitpod-cafe', role: 'CAFE_STAFF' };

function claims(portal = ADMIN, overrides) {
  return {
    userId: ID, userType: 'STAFF', role: portal.role, iss: 'fitpod', aud: portal.aud,
    purpose: 'staff-access', jti: '33333333-3333-4333-8333-333333333333', iat: NOW - 1, exp: NOW + 899,
    ...overrides,
  };
}

function sign(payload = claims(), key = KEY, algorithm = 'HS256') {
  return jwt.sign(payload, key, { algorithm });
}

// The JWT issuer refuses malformed claim types, so these fixtures sign their
// JSON directly to exercise the verifier rather than the library's sign API.
function signMalformed(payload) {
  const toSegment = value => Buffer.from(JSON.stringify(value)).toString('base64url');
  const input = `${toSegment({ alg: 'HS256', typ: 'JWT' })}.${toSegment(payload)}`;
  return `${input}.${createHmac('sha256', KEY).update(input).digest('base64url')}`;
}

function omit(...fields) {
  const result = claims();
  for (const field of fields) delete result[field];
  return result;
}

function staff(id = ID, role = ADMIN.role) {
  return { id, user_type: 'STAFF', role };
}

function result(rows) {
  return { rows, rowCount: rows.length };
}

async function request({ portal = ADMIN, token = sign(claims(portal)), headers, additions, dependencies,
  identity = userId => staff(userId, portal.role), revoked = () => false, next } = {}) {
  const calls = [];
  const deps = {
    signingKey: KEY,
    now: () => NOW,
    revocationRepository: { isRevoked: async digest => { calls.push(['revocation', digest]); return revoked(digest); } },
    identityRepository: { findEligibleStaff: async userId => { calls.push(['identity', userId]); return identity(userId); } },
    ...dependencies,
  };
  const req = {
    app: { locals: { staffAuthorization: deps } },
    headers: headers ?? { authorization: `Bearer ${token}` },
    ...additions,
  };
  const reply = { headers: {}, nextCalls: 0, responses: 0 };
  const res = {
    set(name, value) { reply.headers[name] = value; return this; },
    status(status) { reply.status = status; return this; },
    json(body) { reply.body = body; reply.responses++; return this; },
  };
  await portal.guard(req, res, () => { reply.nextCalls++; return next?.(); });
  return { req, reply, calls };
}

function denied(outcome, status, code) {
  const { req, reply } = outcome;
  assert.equal(reply.status, status);
  assert.equal(reply.body.success, false);
  assert.deepEqual(reply.body.data, { code });
  assert.deepEqual(Object.keys(reply.body), ['success', 'message', 'data']);
  assert.equal(reply.headers['Cache-Control'], 'no-store');
  assert.equal(reply.headers['WWW-Authenticate'], status === 401 ? 'Bearer' : undefined);
  assert.equal(reply.nextCalls, 0);
  assert.equal(reply.responses, 1);
  assert.equal(Object.hasOwn(req, 'user'), false);
}

function allowed(outcome, userId, role) {
  assert.equal(outcome.reply.nextCalls, 1);
  assert.equal(outcome.reply.responses, 0);
  assert.deepEqual(outcome.req.user, { id: userId, userId, userType: 'STAFF', role });
}

test('J01/R01/R25/R26/S01: default Admin export accepts only the minimal verified identity', async () => {
  const outcome = await request({ identity: id => ({ ...staff(id), employee_code: 'fixture', email: 'unit@example.invalid' }) });
  allowed(outcome, ID, 'ADMIN');
});

test('J02/R02: default Cafe Staff export accepts its own portal', async () => {
  allowed(await request({ portal: CAFE }), ID, 'CAFE_STAFF');
});

const badRequests = [
  ['J03 missing header', () => ({ headers: {} }), 'STAFF_AUTH_REQUIRED'],
  ['J04 empty header', () => ({ headers: { authorization: '' } })],
  ['J05 unsupported scheme', () => ({ headers: { authorization: 'Basic abc' } })],
  ['J06 missing bearer token', () => ({ headers: { authorization: 'Bearer ' } })],
  ['J07 malformed token', () => ({ token: 'broken.jwt' })],
  ['J07 noncanonical base64url', () => ({ token: 'a.bb.cc' })],
  ['J08 invalid signature', () => ({ token: sign().replace(/\.[^.]+$/, `.${Buffer.alloc(32).toString('base64url')}`) })],
  ['J09 alg=none', () => ({ token: sign(claims(), null, 'none') })],
  ['J10 disallowed HMAC algorithm', () => ({ token: sign(claims(), KEY, 'HS384') })],
  ['J10 disallowed asymmetric algorithm', () => {
    const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
    return { token: sign(claims(), privateKey, 'RS256') };
  }],
  ['J11 expired exp boundary', () => ({ token: sign(claims(ADMIN, { exp: NOW })) })],
  ['J12 missing exp', () => ({ token: sign(omit('exp')) })],
  ['J13 missing iat', () => ({ token: signMalformed(omit('iat')) })],
  ['J14 string exp', () => ({ token: signMalformed(claims(ADMIN, { exp: `${NOW + 1}` })) })],
  ['J14 noninteger exp', () => ({ token: signMalformed(claims(ADMIN, { exp: NOW + 0.5 })) })],
  ['J14 string iat', () => ({ token: signMalformed(claims(ADMIN, { iat: `${NOW}` })) })],
  ['J14 noninteger iat', () => ({ token: signMalformed(claims(ADMIN, { iat: NOW - 0.5 })) })],
  ['J15 exp equals iat', () => ({ token: sign(claims(ADMIN, { iat: NOW + 1, exp: NOW + 1 })) })],
  ['J15 exp before iat', () => ({ token: sign(claims(ADMIN, { iat: NOW + 2, exp: NOW + 1 })) })],
  ['J16 901-second lifetime', () => ({ token: sign(claims(ADMIN, { exp: NOW + 900 })) })],
  ['J17 future iat', () => ({ token: sign(claims(ADMIN, { iat: NOW + 1 })) })],
  ['J18 future nbf', () => ({ token: sign(claims(ADMIN, { nbf: NOW + 1 })) })],
  ['J18 noninteger nbf', () => ({ token: signMalformed(claims(ADMIN, { nbf: NOW - 0.5 })) })],
  ['J19 missing issuer', () => ({ token: sign(omit('iss')) })],
  ['J20 wrong issuer', () => ({ token: sign(claims(ADMIN, { iss: 'unrelated' })) })],
  ['J21 missing audience', () => ({ token: sign(omit('aud')) })],
  ['J22 wrong audience', () => ({ token: sign(claims(ADMIN, { aud: CAFE.aud })) })],
  ['J23 multiple audiences', () => ({ token: sign(claims(ADMIN, { aud: [ADMIN.aud, CAFE.aud] })) })],
  ['J23 single-element audience array', () => ({ token: sign(claims(ADMIN, { aud: [ADMIN.aud] })) })],
  ['J24 missing purpose', () => ({ token: sign(omit('purpose')) })],
  ['J25 wrong purpose', () => ({ token: sign(claims(ADMIN, { purpose: 'refresh' })) })],
  ['J26 missing jti', () => ({ token: sign(omit('jti')) })],
  ['J27 empty jti', () => ({ token: sign(claims(ADMIN, { jti: '' })) })],
  ['J27 non-string jti', () => ({ token: sign(claims(ADMIN, { jti: 17 })) })],
  ['J27 oversized jti', () => ({ token: sign(claims(ADMIN, { jti: 'a'.repeat(129) })) })],
  ['J27 disallowed jti character', () => ({ token: sign(claims(ADMIN, { jti: 'bad id' })) })],
  ['J28 missing userId', () => ({ token: sign(omit('userId')) })],
  ['J29 invalid UUID', () => ({ token: sign(claims(ADMIN, { userId: 'not-a-uuid' })) })],
  ['J30 missing userType', () => ({ token: sign(omit('userType')) })],
  ['J31 CUSTOMER userType on staff key', () => ({ token: sign(claims(ADMIN, { userType: 'CUSTOMER' })) })],
  ['J32 missing role', () => ({ token: sign(omit('role')) })],
  ['J33 unknown role', () => ({ token: sign(claims(ADMIN, { role: 'OTHER' })) })],
  ['J33 role claim mismatched with its audience', () => ({ token: sign(claims(ADMIN, { role: CAFE.role })) })],
  ['J34 legacy generic STAFF token', () => ({ token: sign({ userId: ID, userType: 'STAFF', role: 'ADMIN', iat: NOW - 1, exp: NOW + 600 }, CUSTOMER_KEY) })],
  ['J34 legacy claims still fail under the staff key', () => ({ token: sign(omit('iss', 'aud', 'purpose', 'jti')) })],
  ['J35/R05 customer token to Admin', () => ({ token: sign({ userId: ID, userType: 'CUSTOMER', iat: NOW - 1, exp: NOW + 600 }, CUSTOMER_KEY) })],
  ['R06 customer token to Cafe', () => ({ portal: CAFE, token: sign({ userId: ID, userType: 'CUSTOMER', iat: NOW - 1, exp: NOW + 600 }, CUSTOMER_KEY) })],
  ['J36 duplicate raw headers', () => ({ additions: { rawHeaders: ['Authorization', `Bearer ${sign()}`, 'aUtHoRiZaTiOn', ''] } })],
  ['J36 duplicate distinct headers', () => ({ additions: { headersDistinct: { authorization: [`Bearer ${sign()}`, `Bearer ${sign()}`] } } })],
  ['J36 combined credentials', () => ({ headers: { authorization: `Bearer ${sign()}, Bearer ${sign()}` } })],
  ['J36 array header', () => ({ headers: { authorization: [`Bearer ${sign()}`] } })],
  ['J37 oversized bearer', () => ({ token: `${'a'.repeat(4096)}.bb.cc` })],
  ['J40 unrelated signing key', () => ({ token: sign(claims(), OTHER_KEY) })],
  ['R03 Admin token to Cafe', () => ({ portal: CAFE, token: sign() })],
  ['R04 Cafe token to Admin', () => ({ token: sign(claims(CAFE)) })],
  ['bearer with two spaces', () => ({ headers: { authorization: `Bearer  ${sign()}` } })],
  ['bearer with a tab', () => ({ headers: { authorization: `Bearer\t${sign()}` } })],
  ['bearer with trailing newline', () => ({ headers: { authorization: `Bearer ${sign()}\n` } })],
  ['token supplied only through body', () => ({ headers: {}, additions: { body: { token: sign() } } }), 'STAFF_AUTH_REQUIRED'],
  ['token supplied only through query', () => ({ headers: {}, additions: { query: { token: sign() } } }), 'STAFF_AUTH_REQUIRED'],
  ['token supplied only through cookies', () => ({ headers: { cookie: `token=${sign()}` }, additions: { cookies: { token: sign() } } }), 'STAFF_AUTH_REQUIRED'],
];

for (const [description, options, code = 'STAFF_AUTH_INVALID'] of badRequests) {
  test(description, async () => {
    const outcome = await request(options());
    denied(outcome, 401, code);
    assert.deepEqual(outcome.calls, []);
  });
}

test('mixed-case Bearer and nbf at the current second are accepted', async () => {
  allowed(await request({ headers: { authorization: `bEaReR ${sign(claims(ADMIN, { nbf: NOW }))}` } }), ID, ADMIN.role);
});

test('J38 default guard without runtime composition returns 503', async () => {
  denied(await request({ additions: { app: { locals: {} } } }), 503, 'STAFF_AUTH_UNAVAILABLE');
});

test('J39 missing, short and string keys fail closed before any repository call', async () => {
  for (const signingKey of [undefined, randomBytes(31), 'x'.repeat(32)]) {
    const outcome = await request({ dependencies: { signingKey } });
    denied(outcome, 503, 'STAFF_AUTH_UNAVAILABLE');
    assert.deepEqual(outcome.calls, []);
  }
});

test('staff and customer synthetic keys are separate at the verifier boundary', async () => {
  const staffToken = sign();
  assert.throws(() => jwt.verify(staffToken, CUSTOMER_KEY), jwt.JsonWebTokenError);
  assert.equal(jwt.verify(staffToken, KEY).userType, 'STAFF');
});

test('untrusted key-selection headers do not change the injected verification key', async () => {
  const header = { kid: 'unknown-key', jku: 'https://keys.example.invalid/jwks', x5u: 'https://keys.example.invalid/cert' };
  allowed(await request({ token: jwt.sign(claims(), KEY, { algorithm: 'HS256', header }) }), ID, ADMIN.role);
  denied(await request({ token: jwt.sign(claims(), OTHER_KEY, { algorithm: 'HS256', header }) }), 401, 'STAFF_AUTH_INVALID');
});

const ineligible = [
  ['R07 missing user', null],
  ['R08 suspended user', { account_status: 'SUSPENDED' }],
  ['R09 unknown status', { account_status: 'FUTURE_STATUS' }],
  ['R10 soft-deleted user', { deleted_at: 'fixture' }],
  ['R11 customer account', { user_type: 'CUSTOMER' }],
  ['R12 missing staff profile', { profile: null }],
  ['R13 missing role', { role: null }],
];

for (const [description, overrides] of ineligible) {
  test(`${description}: mock SQL adapter returns no eligible row`, async () => {
    // This fixture models the JOIN/WHERE projection. It is not a SQL interpreter.
    const row = overrides && { ...staff(), account_status: 'ACTIVE', deleted_at: null, profile: {}, ...overrides };
    const repo = createStaffIdentityRepository(async () => result(row?.user_type === 'STAFF'
      && row.account_status === 'ACTIVE' && row.deleted_at === null && row.profile && row.role ? [row] : []));
    denied(await request({ dependencies: { identityRepository: repo } }), 403, 'STAFF_ACCESS_DENIED');
  });
}

test('R14 current other portal role yields 403', async () => {
  denied(await request({ identity: id => staff(id, CAFE.role) }), 403, 'STAFF_ACCESS_DENIED');
});

test('R15/R28–R30 fresh role lookup rejects a previously accepted token on its next use', async () => {
  const token = sign();
  let currentRole = ADMIN.role;
  const identity = id => staff(id, currentRole);
  allowed(await request({ token, identity }), ID, ADMIN.role);
  currentRole = CAFE.role;
  const outcome = await request({ token, identity });
  denied(outcome, 403, 'STAFF_ACCESS_DENIED');
  assert.deepEqual(outcome.calls.map(([name]) => name), ['revocation', 'identity']);
});

const invalidIdentities = [
  ['R16 multiple rows', () => [staff(), staff()]],
  ['R17 different UUID', () => staff(OTHER_ID)],
  ['R18 malformed result', () => undefined],
  ['R18 ineligible type in returned row', () => ({ ...staff(), user_type: 'CUSTOMER' })],
  ['R19 unexpected persisted role', () => staff(ID, 'OTHER')],
  ['R20 repository rejection', async () => { throw new Error('synthetic repository failure'); }],
];

for (const [description, identity] of invalidIdentities) {
  test(description, async () => denied(await request({ identity }), 503, 'STAFF_AUTH_UNAVAILABLE'));
}

test('R20 missing identity repository returns 503 after revocation verification', async () => {
  const outcome = await request({ dependencies: { identityRepository: undefined } });
  denied(outcome, 503, 'STAFF_AUTH_UNAVAILABLE');
  assert.deepEqual(outcome.calls.map(([name]) => name), ['revocation']);
});

test('R21–R24 HTTP identity overrides cannot replace the UUID, role, or response identity', async () => {
  const outcome = await request({
    headers: { authorization: `Bearer ${sign()}`, 'x-user-id': OTHER_ID, 'x-role': CAFE.role },
    additions: { body: { userId: OTHER_ID }, params: { userId: OTHER_ID }, query: { role: CAFE.role }, user: { id: OTHER_ID, role: CAFE.role, injected: true } },
  });
  allowed(outcome, ID, ADMIN.role);
  assert.deepEqual(outcome.calls.at(-1), ['identity', ID]);
});

test('R24/R27 denied request clears pre-existing req.user', async () => {
  denied(await request({ headers: {}, additions: { user: staff() } }), 401, 'STAFF_AUTH_REQUIRED');
});

for (const [description, portal] of [['S02 revoked Admin', ADMIN], ['S03 revoked Cafe Staff', CAFE]]) {
  test(`${description}: S11 skips identity lookup`, async () => {
    const outcome = await request({ portal, revoked: () => true });
    denied(outcome, 401, 'STAFF_AUTH_INVALID');
    assert.deepEqual(outcome.calls.map(([name]) => name), ['revocation']);
  });
}

test('S04 missing revocation repository fails closed', async () => {
  denied(await request({ dependencies: { revocationRepository: undefined } }), 503, 'STAFF_AUTH_UNAVAILABLE');
});

for (const [description, revoked] of [
  ['S05/S15 revocation repository rejection', async () => { throw new Error('synthetic revocation failure'); }],
  ['S06 revocation result undefined', () => undefined],
  ['S07 malformed revocation result', () => ({ revoked: false })],
]) {
  test(description, async () => {
    const outcome = await request({ revoked });
    denied(outcome, 503, 'STAFF_AUTH_UNAVAILABLE');
    assert.deepEqual(outcome.calls.map(([name]) => name), ['revocation']);
  });
}

test('S08–S10/S14 adapter sees only the full token digest first, then the verified UUID', async () => {
  const token = sign();
  const calls = [];
  const repo = createStaffIdentityRepository(async (sql, values) => {
    calls.push([sql, values]);
    return calls.length === 1 ? result([{ revoked: false }]) : result([staff()]);
  });
  allowed(await request({ token, dependencies: { revocationRepository: repo, identityRepository: repo } }), ID, ADMIN.role);
  assert.equal(calls.length, 2);
  assert.match(calls[0][0], /SELECT EXISTS\s*\(\s*SELECT 1 FROM public\.revoked_auth_sessions\s+WHERE token_hash = \$1 AND expires_at > CURRENT_TIMESTAMP\s*\) AS revoked/);
  assert.deepEqual(calls[0][1], [createHash('sha256').update(token).digest('hex')]);
  assert.deepEqual(calls[1][1], [ID]);
  assert.equal(JSON.stringify(calls).includes(token), false);
});

test('S12/S13 token revoked after a successful request is denied on the next request', async () => {
  const token = sign();
  let isRevoked = false;
  const revoked = () => isRevoked;
  allowed(await request({ token, revoked }), ID, ADMIN.role);
  isRevoked = true;
  const outcome = await request({ token, revoked });
  denied(outcome, 401, 'STAFF_AUTH_INVALID');
  assert.deepEqual(outcome.calls.map(([name]) => name), ['revocation']);
});

test('repository identity query uses the exact minimal parameterized SELECT and handles zero and one row', async () => {
  let rows = [];
  const repo = createStaffIdentityRepository(async (sql, values) => {
    assert.equal(sql.trim().replace(/\s+/g, ' '), "SELECT u.id, u.user_type, r.name AS role FROM public.users AS u JOIN public.staff_profiles AS sp ON sp.user_id = u.id JOIN public.roles AS r ON r.id = sp.role_id WHERE u.id = $1::uuid AND u.user_type = 'STAFF' AND u.account_status = 'ACTIVE' AND u.deleted_at IS NULL AND (r.name <> 'ADMIN' OR NOT EXISTS ( SELECT FROM public.roles WHERE name = 'SUPER_ADMIN' ))");
    assert.deepEqual(values, [ID]);
    return result(rows);
  });
  assert.equal(await repo.findEligibleStaff(ID), null);
  rows = [staff()];
  assert.deepEqual(await repo.findEligibleStaff(ID), staff());
});

test('repository rejects ambiguous and malformed identities, inconsistent counts and invalid inputs', async () => {
  for (const queryResult of [undefined, { rows: [] }, { rows: [staff()], rowCount: 0 }, result([staff(), staff()]), result([staff(OTHER_ID)]), result([{}])]) {
    const repo = createStaffIdentityRepository(async () => queryResult);
    await assert.rejects(repo.findEligibleStaff(ID));
  }
  let calls = 0;
  const repo = createStaffIdentityRepository(async () => { calls++; });
  await assert.rejects(repo.findEligibleStaff('invalid UUID'));
  await assert.rejects(repo.isRevoked('not a digest'));
  assert.equal(calls, 0);
});

test('repository requires exactly one boolean revocation answer and propagates query failures', async () => {
  const hash = 'a'.repeat(64);
  assert.equal(await createStaffIdentityRepository(async () => result([{ revoked: true }])).isRevoked(hash), true);
  for (const rows of [[], [{}], [{ revoked: 'false' }], [{ revoked: true }, { revoked: false }]]) {
    await assert.rejects(createStaffIdentityRepository(async () => result(rows)).isRevoked(hash));
  }
  const failure = new Error('synthetic adapter failure');
  const repo = createStaffIdentityRepository(async () => { throw failure; });
  await assert.rejects(repo.isRevoked(hash), error => error === failure);
  await assert.rejects(repo.findEligibleStaff(ID), error => error === failure);
});

test('dependency failures disclose no synthetic secrets, stack, URL, or token digest', async () => {
  const token = sign();
  const markers = ['synthetic-password', token, createHash('sha256').update(token).digest('hex'), 'postgresql://fixture.invalid/db', 'synthetic-stack-marker'];
  const error = new Error(markers.slice(0, 4).join(' '));
  error.stack = markers[4];
  const outcome = await request({ token, identity: async () => { throw error; } });
  denied(outcome, 503, 'STAFF_AUTH_UNAVAILABLE');
  for (const marker of markers) assert.equal(JSON.stringify(outcome.reply).includes(marker), false);
});

test('downstream rejection is passed to Express without a second response', async () => {
  const failure = new Error('synthetic downstream error');
  await assert.rejects(request({ next: () => Promise.reject(failure) }), error => error === failure);
});

test('concurrent requests use independent users, roles, tokens and identity objects', async () => {
  const adminToken = sign();
  const cafeToken = sign(claims(CAFE, { userId: OTHER_ID, jti: 'second-fixture' }));
  const deniedToken = sign(claims(ADMIN, { jti: 'third-fixture' }));
  const deniedDigest = createHash('sha256').update(deniedToken).digest('hex');
  const revoked = async digest => digest === deniedDigest;
  let finishAdmin;
  const holdAdmin = new Promise(resolve => { finishAdmin = resolve; });
  const adminPending = request({ token: adminToken, revoked, identity: async id => { await holdAdmin; return staff(id); } });
  const [cafe, failed] = await Promise.all([
    request({ portal: CAFE, token: cafeToken, revoked, identity: id => staff(id, CAFE.role) }),
    request({ token: deniedToken, revoked }),
  ]);
  finishAdmin();
  const admin = await adminPending;
  allowed(admin, ID, ADMIN.role);
  allowed(cafe, OTHER_ID, CAFE.role);
  denied(failed, 401, 'STAFF_AUTH_INVALID');
  assert.notEqual(admin.req.user, cafe.req.user);
  assert.deepEqual(admin.calls, [['revocation', createHash('sha256').update(adminToken).digest('hex')], ['identity', ID]]);
  assert.deepEqual(cafe.calls, [['revocation', createHash('sha256').update(cafeToken).digest('hex')], ['identity', OTHER_ID]]);
  assert.deepEqual(failed.calls, [['revocation', deniedDigest]]);
});
