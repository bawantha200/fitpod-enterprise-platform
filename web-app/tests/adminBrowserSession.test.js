import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { randomUUID } from 'node:crypto';
import { setImmediate as settle } from 'node:timers/promises';
import test from 'node:test';
import { createAdminBrowserSession } from '../src/admin/auth/adminBrowserSession.js';
import { browserEnrollmentKey, createAdminBrowserCoordination } from '../src/admin/auth/adminBrowserCoordination.js';
import { createAdminAuthApi } from '../src/admin/auth/adminAuthApi.js';
import { createPortalTransport, PortalApiError } from '../src/shared/services/api/portalTransport.js';

const user = { id: randomUUID(), name: 'Fixture Admin', email: 'fixture@example.test', employeeCode: null,
  userType: 'STAFF', role: 'ADMIN' };
const credentials = { email: user.email, password: 'fixture password' };
const secret = 'fixture.in-memory.jwt';
const error = kind => new PortalApiError(kind);

function fixture() {
  let elapsed = 0;
  let sequence = 0;
  let lastActivityAt = 0;
  let ref;
  let lane = Promise.resolve();
  const values = new Map();
  const listeners = new Set();
  const calls = [];
  const epoch = 2_000_000_000_000;
  const controls = {};
  const timing = () => ({ sessionRef: ref, serverNow: epoch + elapsed, lastActivityAt: epoch + lastActivityAt,
    idleExpiresAt: epoch + lastActivityAt + 900_000 });
  const tokenResult = () => ({ ...timing(), token: secret + sequence++, userId: user.id,
    accessExpiresAt: Math.min(timing().idleExpiresAt, epoch + elapsed + (controls.accessLifetime ?? 900_000)) });
  const matched = expected => {
    if (!ref || elapsed >= lastActivityAt + 900_000) throw error('unauthorized');
    if (expected && expected !== ref) throw error('session-mismatch');
  };
  const operation = (name, handler) => async (...args) => {
    calls.push([name, ...args]);
    if (controls[name]) await controls[name](...args);
    return handler(...args);
  };
  const api = {
    login: operation('login', () => { ref = randomUUID(); lastActivityAt = elapsed; return tokenResult(); }),
    status: operation('status', expected => { matched(expected); return timing(); }),
    refresh: operation('refresh', expected => { matched(expected); return tokenResult(); }),
    identity: operation('identity', () => user),
    logout: operation('logout', (token, signal, expected) => { matched(expected); ref = null; }),
    activity: operation('activity', (kind, token, expected) => {
      matched(expected);
      const extended = kind === 'continue' || elapsed - lastActivityAt >= 15_000;
      if (extended) lastActivityAt = elapsed;
      return { ...timing(), extended };
    }),
    request: operation('request', () => ({ data: 'protected' })),
  };
  const storage = {
    getItem: key => values.get(key) ?? null,
    setItem(key, value) {
      if (controls.writeBlocked?.(key)) throw new Error('fixture storage denied');
      if (values.get(key) === value) return;
      values.set(key, value);
      for (const listener of listeners) queueMicrotask(() => listener({ key, newValue: value }));
    },
    removeItem(key) {
      if (!values.delete(key)) return;
      for (const listener of listeners) queueMicrotask(() => listener({ key, newValue: null }));
    },
  };
  function tab({ locks = true } = {}) {
    const view = {
      navigator: locks ? { locks: { request(name, callback) {
        const operation = lane.then(callback);
        lane = operation.catch(() => {});
        return operation;
      } } } : {},
      localStorage: storage,
      addEventListener: (name, listener) => listeners.add(listener),
      removeEventListener: (name, listener) => listeners.delete(listener),
    };
    const browser = createAdminBrowserCoordination(view);
    const model = createAdminBrowserSession({ api, browser, now: () => elapsed });
    model.start();
    return model;
  }
  return { api, tab, values, storage, controls, calls, ref: () => ref, time: n => { elapsed = n; } };
}

async function login(f) {
  const first = f.tab();
  await settle();
  await first.login(credentials);
  return first;
}

test('same-profile tabs restore their own JWTs through one cookie-operation lock', async () => {
  const f = fixture();
  const first = await login(f);
  const hold = Promise.withResolvers();
  f.controls.refresh = () => hold.promise;
  const second = f.tab();
  const third = f.tab();
  await settle();
  assert.equal(second.getSnapshot().status, 'restoring');
  assert.equal(third.getSnapshot().status, 'restoring');
  assert.equal(f.calls.filter(([name]) => name === 'refresh').length, 1);
  first.checkExpiry(true);
  await settle();
  assert.equal(f.calls.filter(([name]) => name === 'status').length, 1);
  second.stop();
  await settle();
  assert.equal(f.calls.filter(([name]) => name === 'refresh').length, 1);
  hold.resolve();
  await settle();
  assert.equal(second.getSnapshot().status, 'initializing');
  for (const tab of [first, third]) {
    assert.equal(tab.getSnapshot().sessionRef, f.ref());
    assert.equal(tab.getSnapshot().status, 'signed-in');
  }
  const fourth = f.tab();
  await settle();
  assert.equal(fourth.getSnapshot().sessionRef, f.ref());
  assert.equal(f.calls.filter(([name]) => name === 'login').length, 1);
  assert.ok(!JSON.stringify([...f.values]).includes(secret));
  const tokens = f.calls.filter(([name]) => name === 'identity').map(([, token]) => token);
  assert.equal(new Set(tokens).size, tokens.length);
});

test('concurrent password submissions enroll one family and the other tab restores', async () => {
  const f = fixture();
  const first = f.tab();
  const second = f.tab();
  await settle();
  const results = await Promise.allSettled([first.login(credentials), second.login(credentials)]);
  assert.equal(results.filter(result => result.status === 'fulfilled').length, 1);
  await settle();
  assert.equal(second.getSnapshot().sessionRef, first.getSnapshot().sessionRef);
  assert.equal(f.calls.filter(([name]) => name === 'login').length, 1);
});

test('logout gates delayed refresh, pending new tabs and failed retry until confirmed', async () => {
  const f = fixture();
  const first = await login(f);
  const hold = Promise.withResolvers();
  f.controls.refresh = () => hold.promise;
  const second = f.tab();
  await settle();
  f.controls.logout = () => { throw error('unavailable'); };
  const operation = first.logout();
  await settle();
  const third = f.tab();
  await settle();
  assert.equal(first.getSnapshot().status, 'signing-out');
  assert.equal(second.getSnapshot().status, 'logout-failed');
  assert.equal(third.getSnapshot().status, 'logout-failed');
  assert.equal(f.calls.filter(([name]) => name === 'logout').length, 0);
  hold.resolve();
  await operation;
  assert.equal(first.getSnapshot().status, 'logout-failed');
  f.controls.logout = () => { throw error('unauthorized'); };
  await third.logout();
  assert.equal(third.getSnapshot().status, 'logout-failed');
  delete f.controls.logout;
  await third.logout();
  await settle();
  for (const tab of [first, second, third]) assert.equal(tab.getSnapshot().status, 'signed-out');
  assert.equal(f.values.has(browserEnrollmentKey), false);
});

test('abandoned logout requires password and preserves the family binding across tabs', async () => {
  const f = fixture();
  const first = await login(f);
  const oldRef = f.ref();
  f.controls.logout = () => { throw error('network'); };
  await first.logout();
  first.signOutLocally();
  const peer = f.tab();
  await settle();
  assert.equal(peer.getSnapshot().localSignOut, true);
  f.controls.login = () => { throw error('session-mismatch'); };
  await assert.rejects(peer.login(credentials), { kind: 'session-mismatch' });
  assert.equal(peer.getSnapshot().localSignOut, true);
  delete f.controls.login;
  await peer.login(credentials);
  await settle();
  assert.notEqual(peer.getSnapshot().sessionRef, oldRef);
  assert.equal(f.calls.filter(([name]) => name === 'login').at(-1)[3], oldRef);
  assert.equal(first.getSnapshot().sessionRef, peer.getSnapshot().sessionRef);
});

test('a peer logout blocks a password response already in flight and retires its unclaimed cookie', async () => {
  const f = fixture();
  const first = await login(f);
  const peer = f.tab();
  await settle();
  const oldRef = f.ref();
  first.returnToSignIn();
  const held = Promise.withResolvers();
  f.controls.login = () => held.promise;
  const signingIn = assert.rejects(first.login(credentials), { kind: 'cancelled' });
  await settle();
  const logout = peer.logout();
  await settle();
  assert.equal(f.calls.filter(([name]) => name === 'logout').length, 0);
  held.resolve();
  await signingIn;
  await logout;
  const logoutRefs = f.calls.filter(([name]) => name === 'logout').map(([, , , ref]) => ref);
  assert.notEqual(logoutRefs[0], oldRef);
  assert.equal(logoutRefs[1], oldRef);
  assert.equal(f.ref(), null);
  assert.equal(first.getSnapshot().status, 'logout-failed');
  assert.equal(peer.getSnapshot().status, 'logout-failed');
  assert.match(f.values.get(browserEnrollmentKey), new RegExp(oldRef));
});

test('warning synchronization verifies peer activity and hides content at authoritative expiry', async () => {
  const f = fixture();
  const first = await login(f);
  const peer = f.tab();
  await settle();
  f.time(840_000);
  first.tick();
  peer.tick();
  assert.equal(first.getSnapshot().seconds, 60);
  assert.equal(peer.getSnapshot().status, 'expiring');
  f.controls.activity = () => { throw error('network'); };
  await first.continueSession();
  assert.equal(first.getSnapshot().activityError.kind, 'network');
  assert.equal(peer.getSnapshot().status, 'expiring');
  delete f.controls.activity;
  const verifying = Promise.withResolvers();
  f.controls.status = () => verifying.promise;
  await first.continueSession();
  await settle();
  assert.equal(first.getSnapshot().status, 'signed-in');
  assert.equal(peer.getSnapshot().status, 'expiring');
  verifying.resolve();
  await settle();
  assert.equal(peer.getSnapshot().status, 'signed-in');
  f.time(1_740_000);
  peer.tick();
  assert.equal(peer.getSnapshot().status, 'restoring');
  await assert.rejects(peer.request({ path: '/bookings' }), { kind: 'unauthorized' });
  await settle();
  assert.equal(peer.getSnapshot().status, 'expired');
});

test('activity hints require an authoritative read and cannot extend a warning on their own', async () => {
  const f = fixture();
  const first = await login(f);
  f.time(850_000);
  first.tick();
  assert.equal(first.getSnapshot().seconds, 50);
  const before = f.calls.filter(([name]) => name === 'status').length;
  const hintKey = 'fitpod.admin.browser-v1.activity';
  const metadata = { version: 1, sessionRef: f.ref() };
  f.storage.setItem(hintKey, JSON.stringify({ ...metadata, lastActivityAt: 2_000_000_010_000 }));
  await settle();
  assert.equal(f.calls.filter(([name]) => name === 'status').length, before + 1);
  assert.equal(first.getSnapshot().seconds, 50);
  f.storage.setItem(hintKey, JSON.stringify({ ...metadata, lastActivityAt: 1_999_999_999_999 }));
  await settle();
  assert.equal(f.calls.filter(([name]) => name === 'status').length, before + 1);
  assert.equal(first.getSnapshot().status, 'expiring');
});

test('removing enrollment while tabs are open cancels a previously authorized request', async () => {
  const f = fixture();
  const first = await login(f);
  const peer = f.tab();
  await settle();
  const held = Promise.withResolvers();
  f.controls.request = () => held.promise;
  const pending = assert.rejects(peer.request({ path: '/bookings' }), { kind: 'cancelled' });
  await settle();
  f.storage.removeItem(browserEnrollmentKey);
  await settle();
  assert.equal(first.getSnapshot().status, 'signed-out');
  assert.equal(peer.getSnapshot().status, 'signed-out');
  held.resolve();
  await pending;
  await assert.rejects(first.request({ path: '/bookings' }), { kind: 'unauthorized' });
});

test('foreground activity coalesces and a revoked bearer does not replay a business mutation', async () => {
  const f = fixture();
  const first = await login(f);
  f.time(20_000);
  first.reportActivity();
  first.reportActivity();
  await settle();
  first.reportActivity();
  assert.equal(f.calls.filter(([name]) => name === 'activity').length, 1);
  f.controls.request = () => { throw error('unauthorized'); };
  f.controls.status = () => { throw error('unauthorized'); };
  await assert.rejects(first.request({ path: '/reports', method: 'POST' }), { kind: 'unauthorized' });
  await settle();
  assert.equal(first.getSnapshot().status, 'signed-out');
  assert.equal(f.calls.filter(([name]) => name === 'request').length, 1);
  assert.equal(f.calls.filter(([name]) => name === 'refresh').length, 0);
});

test('bearer denial cancels its protected work and recovery requires a freshly verified identity', async () => {
  const f = fixture();
  const session = await login(f);
  const business = Promise.withResolvers();
  const identity = Promise.withResolvers();
  f.controls.identity = () => identity.promise;
  f.controls.request = ({ method }) => {
    if (method === 'POST') throw error('unauthorized');
    return business.promise;
  };
  const staleRead = assert.rejects(session.request({ path: '/reports' }), { kind: 'cancelled' });
  await assert.rejects(session.request({ path: '/reports', method: 'POST' }), { kind: 'unauthorized' });
  assert.deepEqual(session.getSnapshot(), { status: 'restoring' });
  const requests = f.calls.filter(([name]) => name === 'request');
  assert.equal(requests.length, 2);
  assert.ok(requests.every(([, { signal }]) => signal.aborted));
  business.resolve();
  await staleRead;
  await settle();
  assert.equal(f.calls.filter(([name]) => name === 'identity').length, 2);
  f.storage.setItem('fitpod.admin.browser-v1.activity', JSON.stringify({
    version: 1, sessionRef: f.ref(), lastActivityAt: 2_000_000_010_000,
  }));
  await settle();
  assert.deepEqual(session.getSnapshot(), { status: 'restoring' });
  await assert.rejects(session.request({ path: '/reports' }), { kind: 'unauthorized' });
  assert.equal(f.calls.filter(([name]) => name === 'request').length, 2);
  identity.resolve();
  await settle();
  assert.equal(session.getSnapshot().status, 'signed-in');
  assert.notEqual(f.calls.filter(([name]) => name === 'identity').at(-1)[1], requests[0][2]);
  assert.equal(f.calls.filter(([name]) => name === 'activity').length, 0);
});

test('simultaneous denied requests share one recovery and dispatch no business retries', async () => {
  const f = fixture();
  const session = await login(f);
  f.controls.request = () => { throw error('unauthorized'); };
  const first = session.request({ path: '/reports', method: 'POST' });
  const second = session.request({ path: '/reports', method: 'POST' });
  const denials = await Promise.allSettled([first, second]);
  assert.deepEqual(denials.map(result => result.reason?.kind).sort(), ['cancelled', 'unauthorized']);
  await settle();
  assert.equal(session.getSnapshot().status, 'signed-in');
  assert.equal(f.calls.filter(([name]) => name === 'refresh').length, 1);
  assert.equal(f.calls.filter(([name]) => name === 'request').length, 2);
});

for (const operation of ['status', 'activity', 'continue']) {
  test(`a retired authorization ignores a successful ${operation} completion`, async () => {
    const f = fixture();
    const session = await login(f);
    const timing = Promise.withResolvers();
    const verification = Promise.withResolvers();
    const snapshots = [];
    session.subscribe(() => snapshots.push(session.getSnapshot()));
    f.controls.identity = () => verification.promise;

    const method = operation === 'status' ? 'status' : 'activity';
    f.controls[method] = () => timing.promise;
    if (operation === 'status') session.checkExpiry(true);
    else if (operation === 'activity') {
      f.time(20_000);
      session.reportActivity();
    } else {
      f.time(850_000);
      session.tick();
    }
    const continuing = operation === 'continue' ? session.continueSession() : undefined;
    await settle();
    const priorCall = f.calls.find(([name]) => name === method);
    const priorSignal = priorCall?.at(-1);
    assert.equal(priorSignal?.aborted, false);

    f.controls.request = () => { throw error('unauthorized'); };
    await assert.rejects(session.request({ path: '/fixture-data' }), { kind: 'unauthorized' });
    const deniedAt = snapshots.length - 1;
    assert.deepEqual(session.getSnapshot(), { status: 'restoring' });
    assert.equal(priorSignal.aborted, true);

    delete f.controls[method];
    timing.resolve();
    await continuing;
    await settle();
    const candidates = f.calls.filter(([name]) => name === 'identity');
    assert.equal(candidates.length, 2);
    assert.notEqual(candidates[0][1], candidates[1][1]);
    assert.ok(snapshots.slice(deniedAt).every(snapshot => !snapshot.user));
    assert.equal(f.calls.filter(([name]) => name === 'request').length, 1);

    verification.resolve();
    await settle();
    assert.ok(['signed-in', 'expiring'].includes(session.getSnapshot().status));
    assert.equal(session.getSnapshot().user.id, user.id);
  });
}

test('only the current verified grant can handle a bearer denial', async () => {
  const f = fixture();
  f.controls.accessLifetime = 60_000;
  const session = await login(f);
  const obsolete = Promise.withResolvers();
  f.controls.request = () => obsolete.promise;
  const oldRead = assert.rejects(session.request({ path: '/reports' }), { kind: 'cancelled' });
  f.time(31_000);
  session.tick();
  await settle();
  assert.equal(session.getSnapshot().status, 'signed-in');
  assert.equal(f.calls.filter(([name]) => name === 'identity').length, 2);
  obsolete.reject(error('unauthorized'));
  await oldRead;
  await settle();
  assert.equal(session.getSnapshot().status, 'signed-in');
  assert.equal(f.calls.filter(([name]) => name === 'refresh').length, 1);
});

test('a rejected Continue stays locked when identity verification fails', async () => {
  const f = fixture();
  const session = await login(f);
  f.time(850_000);
  session.tick();
  assert.equal(session.getSnapshot().status, 'expiring');
  f.controls.activity = () => { throw error('unauthorized'); };
  f.controls.identity = () => { throw error('forbidden'); };
  const seen = [];
  session.subscribe(() => seen.push(session.getSnapshot()));
  await session.continueSession();
  await settle();
  assert.equal(session.getSnapshot().status, 'forbidden');
  assert.ok(seen.every(snapshot => snapshot.status === 'expiring' || !snapshot.user));
  assert.equal(f.calls.filter(([name]) => name === 'refresh').length, 1);
  assert.equal(f.calls.filter(([name]) => name === 'activity').length, 1);
});

test('a recovery request fails closed on network loss or unavailable coordination', async () => {
  for (const kind of ['network', 'coordination']) {
    const f = fixture();
    const session = await login(f);
    f.controls.request = () => { throw error('unauthorized'); };
    if (kind === 'network') f.controls.status = () => { throw error('network'); };
    else f.controls.writeBlocked = key => key.includes('.storage-check.');
    await assert.rejects(session.request({ path: '/reports' }), { kind: 'unauthorized' });
    await settle();
    assert.equal(session.getSnapshot().status, 'recoverable');
    assert.equal(session.getSnapshot().error.kind, kind);
    assert.equal(f.calls.filter(([name]) => name === 'refresh').length, 0);
  }
});

test('idle expiry and browser-wide logout can end recovery while identity is pending', async () => {
  for (const outcome of ['expiry', 'logout']) {
    const f = fixture();
    const session = await login(f);
    const identity = Promise.withResolvers();
    f.controls.identity = () => identity.promise;
    f.controls.request = () => { throw error('unauthorized'); };
    await assert.rejects(session.request({ path: '/reports' }), { kind: 'unauthorized' });
    await settle();
    assert.equal(session.getSnapshot().status, 'restoring');
    if (outcome === 'expiry') f.time(900_000);
    else await session.logout();
    identity.resolve();
    await settle();
    assert.equal(session.getSnapshot().status, outcome === 'expiry' ? 'expired' : 'signed-out');
    assert.equal(session.getSnapshot().user, undefined);
  }
});

test('a replacement login owns rendering even after the prior family finishes identity verification', async () => {
  const f = fixture();
  const session = await login(f);
  const peer = f.tab();
  await settle();
  const oldRef = f.ref();
  const identity = Promise.withResolvers();
  let firstCandidate;
  f.controls.identity = token => {
    firstCandidate ??= token;
    if (token === firstCandidate) return identity.promise;
  };
  f.controls.request = () => { throw error('unauthorized'); };
  await assert.rejects(session.request({ path: '/reports' }), { kind: 'unauthorized' });
  await settle();
  assert.equal(session.getSnapshot().status, 'restoring');
  await peer.logout();
  await peer.login(credentials);
  await settle();
  assert.notEqual(f.ref(), oldRef);
  assert.equal(session.getSnapshot().sessionRef, f.ref());
  identity.resolve();
  await settle();
  assert.equal(session.getSnapshot().sessionRef, f.ref());
});

test('refresh overlap permits one status-checked recovery and a lost credential requires sign-in', async () => {
  const f = fixture();
  await login(f);
  let refreshes = 0;
  f.controls.refresh = () => { if (++refreshes === 1) throw error('refresh-conflict'); };
  const peer = f.tab();
  await settle();
  assert.equal(peer.getSnapshot().status, 'signed-in');
  assert.deepEqual(f.calls.slice(2).map(([name]) => name), ['status', 'refresh', 'status', 'refresh', 'identity']);
  f.controls.refresh = () => {
    f.controls.status = () => { throw error('unauthorized'); };
    throw error('network');
  };
  const lost = f.tab();
  await settle();
  assert.equal(lost.getSnapshot().status, 'signed-out');
  assert.deepEqual(f.calls.slice(-3).map(([name]) => name), ['status', 'refresh', 'status']);
});

test('missing locks or defective enrollment fail closed, and a marker quota failure retires enrollment', async () => {
  const noLocks = fixture();
  const unavailable = noLocks.tab({ locks: false });
  await settle();
  assert.equal(unavailable.getSnapshot().error.kind, 'coordination');
  assert.equal(noLocks.calls.length, 0);
  const noStorage = fixture();
  noStorage.controls.writeBlocked = () => true;
  const blocked = noStorage.tab();
  await settle();
  assert.equal(blocked.getSnapshot().error.kind, 'coordination');
  assert.equal(noStorage.calls.length, 0);
  const corrupt = fixture();
  corrupt.values.set(browserEnrollmentKey, '{');
  const damaged = corrupt.tab();
  await settle();
  assert.equal(damaged.getSnapshot().error.kind, 'coordination');
  assert.equal(corrupt.calls.length, 0);
  const f = fixture();
  const first = await login(f);
  f.controls.writeBlocked = key => key.includes('.logout.');
  f.controls.logout = () => { throw error('network'); };
  await first.logout();
  assert.equal(first.getSnapshot().status, 'logout-failed');
  assert.equal(f.values.has(browserEnrollmentKey), false);
  const peer = f.tab();
  await settle();
  assert.equal(peer.getSnapshot().status, 'signed-out');
  assert.equal(f.calls.filter(([name]) => name === 'refresh').length, 0);
});

test('shared API validates the protocol and uses cookie-free bearer transport for ordinary endpoints', async () => {
  const sessionRef = randomUUID();
  const iat = 2_000_000_000;
  const token = 'header.' + Buffer.from(JSON.stringify({ iat, exp: iat + 900, sid: sessionRef, sub: user.id,
    userId: user.id, role: user.role, aud: 'fitpod-admin-browser' })).toString('base64url') + '.signature';
  // The database can be ahead of the app clock across the JWT second boundary.
  const when = new Date(iat * 1000 + 1400).toISOString();
  const timing = { sessionRef, serverNow: when, lastActivityAt: when,
    idleExpiresAt: new Date((iat + 900) * 1000 + 1400).toISOString() };
  const calls = [];
  const adapter = async config => {
    calls.push(config);
    const op = config.url.split('/').at(-1);
    return { status: op === 'logout' ? 204 : 200, data: { success: true,
      data: op === 'me' ? user : op === 'session' ? timing : op === 'activity' ? { ...timing, extended: false }
        : { ...timing, user, accessToken: token, tokenType: 'Bearer', expiresIn: 900 } } };
  };
  const transport = createPortalTransport('admin', { persistentAdmin: true, browserSession: true,
    origin: 'https://admin.example.test', adapter });
  const api = createAdminAuthApi(transport, { persistent: true, protocol: 'browser-v1' });
  const signal = new AbortController().signal;
  const login = await api.login(credentials, signal);
  assert.equal(login.accessExpiresAt - login.serverNow, 898_600);
  await api.status(sessionRef, signal);
  await api.refresh(sessionRef, signal);
  await api.identity(token, signal);
  await api.activity('foreground', token, sessionRef, signal);
  await api.logout(undefined, signal, sessionRef);
  await api.logout(token, signal, sessionRef);
  await api.request({ path: '/bookings', signal }, token);
  assert.deepEqual(calls.map(call => call.withCredentials), [true, true, true, false, false, true, false, false]);
  assert.ok(calls.every(call => !call.headers.has('X-FitPod-Tab') && call.fetchOptions.redirect === 'error'));
  assert.deepEqual(calls.map(call => call.headers.get('X-FitPod-Staff-Request')),
    ['browser-v1', 'browser-v1', 'browser-v1', undefined, 'browser-v1', 'browser-v1', 'browser-v1', undefined]);
  assert.deepEqual(calls.map(call => call.signal === signal), [false, true, false, true, true, false, true, true]);
  assert.equal(calls[2].timeout, 0);
  assert.equal(calls[5].headers.get('X-FitPod-Session-Ref'), sessionRef);
  await assert.rejects(api.status(randomUUID(), signal), { kind: 'response' });
  await assert.rejects(createAdminAuthApi(transport, { persistent: true }).login(credentials, signal), { kind: 'response' });
});
