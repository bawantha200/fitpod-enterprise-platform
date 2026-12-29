import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { randomUUID } from 'node:crypto';
import { setImmediate as settle } from 'node:timers/promises';
import test from 'node:test';
import { createAdminAuthApi } from '../src/admin/auth/adminAuthApi.js';
import { createAdminPersistentSession, createAdminSessionClock } from '../src/admin/auth/adminPersistentSession.js';
import { createAdminTabSession, tabStorageKey } from '../src/admin/auth/adminTabSession.js';
import { trackAdminForegroundActivity } from '../src/admin/auth/adminActivityTracker.js';
import { createPortalTransport, PortalApiError } from '../src/shared/services/api/portalTransport.js';

const user = { id: randomUUID(), name: 'Fixture Admin', email: 'admin@example.test', role: 'ADMIN', userType: 'STAFF', employeeCode: null };
const selector = randomUUID();
const credentials = { email: user.email, password: 'test password' };
const token = 'example.token.signature';
const result = { selector, token, userId: user.id, idleMs: 900_000, accessMs: 900_000 };
const error = kind => new PortalApiError(kind);

function fixture({ saved, overrides = {}, owned = true, pending = false } = {}) {
  let stored = saved;
  let storedStatus = pending ? 'logout-pending' : 'active';
  let onLogout;
  let now = 0;
  const calls = [];
  const api = Object.fromEntries(Object.entries({
    login: async () => result,
    status: async () => {},
    refresh: async selector => ({ ...result, selector }),
    identity: async () => user,
    activity: async () => 900_000,
    request: async () => ({ status: 200, data: new Blob() }),
    logout: async () => {},
    ...overrides,
  }).map(([method, run]) => [method, (...args) => { calls.push([method, ...args]); return run(...args); }]));
  const tabs = {
    read: () => stored ? { selector: stored, status: storedStatus } : undefined,
    save: value => { stored = value; storedStatus = 'active'; },
    clear: value => { if (value === stored) { stored = undefined; storedStatus = 'active'; } },
    block: (value, status) => { if (!stored || value === stored) { stored = value; storedStatus = status; } },
    blockedStatus: value => value === stored && storedStatus !== 'active' ? storedStatus : undefined,
    claim: async () => owned,
    release() {},
    rotate: (selector, signal, work) => work(),
    listen: listener => { onLogout = listener; },
    stop() {},
    notifyLogout: (value, type = 'logout') => { calls.push(['notification', value, type]); },
  };
  const session = createAdminPersistentSession({ api, tabs, now: () => now });
  return {
    session, calls, storage: () => stored, advance: ms => { now += ms; session.tick(); },
    state: () => session.getSnapshot(), marker: () => storedStatus, receive: (...args) => onLogout(...args),
  };
}

async function start(f) {
  f.session.start();
  await settle();
}

test('strict mode start/stop rehearsal restores exactly once and waits for server identity', async () => {
  const identity = Promise.withResolvers();
  const f = fixture({ saved: selector, overrides: { identity: () => identity.promise } });
  f.session.start();
  f.session.stop();
  await start(f);
  assert.equal(f.state().status, 'restoring');
  await assert.rejects(f.session.request({ path: '/bookings' }), { kind: 'unauthorized' });
  assert.deepEqual(f.calls.map(([method]) => method), ['status', 'refresh', 'identity']);
  identity.resolve(user);
  await settle();
  assert.equal(f.state().status, 'signed-in');
  assert.ok(!JSON.stringify(f.state()).includes(token));
});

test('independent new tab requires credentials and a fresh selector is stored after verified sign-in', async () => {
  const f = fixture();
  await start(f);
  assert.equal(f.state().status, 'signed-out');
  assert.equal(f.calls.length, 0);
  await f.session.login(credentials);
  assert.equal(f.storage(), selector);
  const second = fixture({ overrides: { login: async () => ({ ...result, selector: randomUUID() }) } });
  await start(second);
  await second.session.login(credentials);
  assert.notEqual(second.storage(), f.storage());
  f.receive(second.storage());
  assert.equal(f.state().status, 'signed-in');
  f.receive(selector);
  assert.equal(f.state().status, 'signed-out');
  assert.equal(second.state().status, 'signed-in');
});

test('declined tab ownership and inherited or restored selectors require password authentication', async () => {
  const f = fixture({ saved: selector, owned: false });
  await start(f);
  assert.equal(f.state().status, 'signed-out');
  assert.equal(f.storage(), undefined);
  assert.equal(f.calls.length, 0);
  for (const config of [{ opener: {} }, { navigation: 'back_forward' }, { discarded: true }, { value: 'invalid' }]) {
    const browser = {
      opener: config.opener,
      document: { wasDiscarded: config.discarded },
      performance: { getEntriesByType: () => [{ type: config.navigation ?? 'reload' }] },
      sessionStorage: { getItem: key => { assert.equal(key, tabStorageKey); return config.value ?? selector; },
        removeItem: () => { browser.cleared = true; } },
    };
    assert.equal(createAdminTabSession(browser).read(), undefined);
    assert.equal(browser.cleared, true);
  }
  const denied = createAdminTabSession({ get sessionStorage() { throw new Error('disabled'); } });
  assert.equal(denied.read(), undefined);
  assert.doesNotThrow(() => denied.save(selector));
});

test('unavailable optional browser coordination keeps a tab usable and respects cancellation', async () => {
  const tabs = createAdminTabSession({});
  const controller = new AbortController();
  assert.equal(await tabs.claim(selector, controller.signal), true);
  assert.equal(await tabs.rotate(selector, controller.signal, () => 'completed'), 'completed');
  assert.doesNotThrow(() => tabs.notifyLogout(selector));
  assert.doesNotThrow(() => tabs.stop());
  controller.abort();
  assert.equal(await tabs.claim(selector, controller.signal), false);
});

test('single-flight renewal is early, preserves inactivity and keeps business requests cookie-free', async () => {
  const held = Promise.withResolvers();
  const f = fixture({ overrides: { login: async () => ({ ...result, accessMs: 40_000 }),
    refresh: () => held.promise } });
  await start(f);
  await f.session.login(credentials);
  f.advance(11_000);
  await settle();
  assert.equal(f.state().status, 'refreshing');
  f.advance(30_000);
  const requests = Array.from({ length: 3 }, () => f.session.request({ path: '/bookings/export.csv' }));
  held.resolve({ ...result, idleMs: 889_000, accessMs: 889_000, token: 'renewed' });
  for (const reply of await Promise.all(requests)) assert.ok(reply.data instanceof Blob);
  assert.equal(f.calls.filter(([method]) => method === 'refresh').length, 1);
  assert.ok(f.calls.filter(([method]) => method === 'request').every(call => call[2] === 'renewed'));
  f.advance(859_000);
  assert.equal(f.state().status, 'expired');
  assert.equal(f.storage(), undefined);
});

test('a late refresh response cannot overwrite a newer accepted activity deadline', async () => {
  const refresh = Promise.withResolvers();
  const f = fixture({ overrides: { login: async () => ({ ...result, accessMs: 40_000 }), refresh: () => refresh.promise } });
  await start(f);
  await f.session.login(credentials);
  f.advance(11_000);
  f.session.reportActivity();
  await settle();
  assert.equal(f.calls.filter(([method]) => method === 'activity').length, 1);
  refresh.resolve({ ...result, idleMs: 889_000, accessMs: 889_000 });
  await settle();
  f.advance(889_000);
  assert.equal(f.state().status, 'expiring');
  assert.equal(f.state().seconds, 11);
});

test('overlap or uncertain rotation probes the cookie and performs at most one recovery rotation', async () => {
  for (const kind of ['refresh-conflict', 'network', 'unavailable']) {
    let attempts = 0;
    const f = fixture({ saved: selector, overrides: { refresh: async () => {
      if (++attempts === 1) throw error(kind);
      return result;
    } } });
    await start(f);
    assert.equal(f.state().status, 'signed-in');
    assert.deepEqual(f.calls.map(([method]) => method), ['status', 'refresh', 'status', 'refresh', 'identity']);
  }
});

test('lost successor requires password sign-in and temporary infrastructure failures preserve the selector', async () => {
  let probes = 0;
  const lost = fixture({ saved: selector, overrides: {
    status: async () => { if (++probes === 2) throw error('unauthorized'); },
    refresh: async () => { throw error('network'); },
  } });
  await start(lost);
  assert.equal(lost.state().status, 'signed-out');
  assert.equal(lost.storage(), undefined);
  assert.equal(lost.calls.filter(([method]) => method === 'refresh').length, 1);
  const offline = fixture({ saved: selector, overrides: {
    status: async () => { if (++probes === 3) throw error('unavailable'); },
  } });
  await start(offline);
  assert.equal(offline.state().status, 'recoverable');
  assert.equal(offline.storage(), selector);
  offline.session.retry();
  await settle();
  assert.equal(offline.state().status, 'signed-in');
});

test('password reauthentication presents only the previously verified same-account selector', async () => {
  let logins = 0;
  const nextSelector = randomUUID();
  const f = fixture({ overrides: {
    login: async () => ++logins === 1 ? { ...result, accessMs: 40_000 } : { ...result, selector: nextSelector },
    refresh: async () => { throw error('network'); },
  } });
  await start(f);
  await f.session.login(credentials);
  f.advance(15_000);
  await settle();
  assert.equal(f.state().status, 'recoverable');
  f.session.returnToSignIn();
  await f.session.login(credentials);
  assert.equal(f.calls.filter(([method]) => method === 'login').at(-1)[3], selector);
  assert.equal(f.storage(), nextSelector);
});

test('warning ignores ordinary activity and waits for server acceptance of Continue Session', async () => {
  let attempts = 0;
  const f = fixture({ overrides: { activity: async () => { if (++attempts === 1) throw error('network'); return 900_000; } } });
  await start(f);
  await f.session.login(credentials);
  f.advance(839_000);
  assert.equal(f.state().seconds, 60);
  f.session.reportActivity();
  await settle();
  assert.equal(attempts, 0);
  await f.session.continueSession();
  assert.equal(f.state().status, 'expiring');
  assert.equal(f.state().activityError.kind, 'network');
  await f.session.continueSession();
  assert.equal(f.state().status, 'signed-in');
  assert.deepEqual(f.calls.filter(([method]) => method === 'activity').map(([, kind]) => kind), ['continue', 'continue']);
  f.advance(900_000);
  assert.equal(f.state().status, 'expired');
});

test('expiry cancels a delayed Continue response and handles forward wake and backward clock changes', async () => {
  const accepted = Promise.withResolvers();
  const f = fixture({ overrides: { activity: () => accepted.promise } });
  await start(f);
  await f.session.login(credentials);
  f.advance(850_000);
  const pending = f.session.continueSession();
  await settle();
  f.advance(50_000);
  accepted.resolve(900_000);
  await pending;
  assert.equal(f.state().status, 'expired');
  assert.equal(f.calls.find(([method]) => method === 'activity').at(-1).aborted, true);
  let wall = 100_000_000;
  let monotonic = 1000;
  const clock = createAdminSessionClock(() => wall, () => monotonic);
  assert.equal(clock(), 0);
  wall -= 120_000;
  monotonic += 35_000;
  assert.equal(clock(), 35_000);
  wall += 1_000_000;
  assert.equal(clock(), 880_000);
  wall -= 1_000_000;
  assert.equal(clock(), 880_000);
});

test('foreground activity is throttled and background requests never report activity', async () => {
  const f = fixture();
  await start(f);
  await f.session.login(credentials);
  await f.session.request({ path: '/bookings' });
  f.advance(20_000);
  await f.session.request({ path: '/bookings' });
  assert.equal(f.calls.filter(([method]) => method === 'activity').length, 0);
  for (let n = 0; n < 10; n++) f.session.reportActivity();
  await settle();
  f.advance(14_999);
  f.session.reportActivity();
  await settle();
  assert.equal(f.calls.filter(([method]) => method === 'activity').length, 1);
  f.advance(1);
  f.session.reportActivity();
  await settle();
  assert.equal(f.calls.filter(([method]) => method === 'activity').length, 2);
});

test('activity tracker ignores hidden, programmatic and low-intent events', () => {
  const events = new Map();
  let reports = 0;
  const document = { visibilityState: 'visible', hasFocus: () => true,
    addEventListener: (type, listener) => events.set(type, listener), removeEventListener: type => events.delete(type) };
  const cleanup = trackAdminForegroundActivity(document, () => reports++);
  assert.equal(events.has('mousemove'), false);
  assert.equal(events.has('visibilitychange'), false);
  events.get('click')({ type: 'click', isTrusted: false });
  events.get('keydown')({ type: 'keydown', isTrusted: true, key: 'Shift' });
  events.get('keydown')({ type: 'keydown', isTrusted: true, repeat: true, key: 'a' });
  document.visibilityState = 'hidden';
  events.get('pointerdown')({ type: 'pointerdown', isTrusted: true });
  document.visibilityState = 'visible';
  events.get('pointerdown')({ type: 'pointerdown', isTrusted: true });
  assert.equal(reports, 1);
  cleanup();
  assert.equal(events.size, 0);
});

test('logout stays hidden after failure, retries, confirms revocation and aborts stale renewal', async () => {
  const rotating = Promise.withResolvers();
  let attempts = 0;
  const f = fixture({ overrides: { login: async () => ({ ...result, accessMs: 60_000 }), refresh: () => rotating.promise,
    logout: async () => { if (++attempts === 1) throw error('network'); } } });
  await start(f);
  await f.session.login(credentials);
  f.advance(40_000);
  await settle();
  await f.session.logout();
  assert.equal(f.state().status, 'logout-failed');
  assert.equal(f.marker(), 'logout-pending');
  assert.equal(f.storage(), selector);
  rotating.resolve(result);
  await settle();
  assert.equal(f.state().status, 'logout-failed');
  await f.session.logout();
  assert.equal(f.marker(), 'active');
  assert.equal(f.state().status, 'signed-out');
  assert.equal(f.storage(), undefined);
  assert.deepEqual(f.calls.filter(([method]) => method === 'notification'),
    [['notification', selector, 'logout-pending'], ['notification', selector, 'logout']]);
  const reload = fixture({ saved: selector, pending: true });
  await start(reload);
  assert.equal(reload.state().status, 'logout-failed');
  assert.equal(reload.calls.length, 0);
});

function storageFixture() {
  let value = null;
  const document = { wasDiscarded: false };
  const browser = {
    navigation: 'navigate',
    publicNotifications: [],
    document,
    history: { state: {} },
    performance: { getEntriesByType: () => [{ type: browser.navigation }] },
    sessionStorage: {
      getItem: () => value,
      setItem: (key, next) => {
        assert.equal(key, tabStorageKey);
        if (browser.blockWrites) throw new Error('Storage write denied');
        value = next;
      },
      removeItem: () => {
        if (browser.blockRemoval) throw new Error('Storage removal denied');
        value = null;
      },
    },
    BroadcastChannel: class {
      postMessage(message) { browser.publicNotifications.push(message); }
      close() {}
    },
  };
  return browser;
}

test('pending logout survives history changes and remount and a 401 leaves revocation uncertain', async () => {
  const browser = storageFixture();
  let logoutAttempt = 0;
  let probes = 0;
  const api = {
    login: async () => result,
    identity: async () => user,
    logout: async () => {
      logoutAttempt++;
      if (logoutAttempt < 3) throw error(logoutAttempt === 1 ? 'network' : 'unauthorized');
    },
    status: async () => { probes++; },
  };
  const open = () => createAdminPersistentSession({ api, tabs: createAdminTabSession(browser) });
  let session = open();
  await start({ session });
  await session.login(credentials);
  await session.logout();
  assert.deepEqual(JSON.parse(browser.sessionStorage.getItem(tabStorageKey)), { selector, status: 'logout-pending' });
  assert.equal(session.getSnapshot().status, 'logout-failed');
  for (const navigation of ['reload', 'navigate', 'back_forward']) {
    session.stop();
    browser.history.state = {};
    browser.navigation = navigation;
    session = open();
    await start({ session });
    assert.equal(session.getSnapshot().status, 'logout-failed');
    assert.equal(probes, 0);
  }
  await session.logout();
  assert.equal(session.getSnapshot().status, 'logout-failed');
  await session.logout();
  assert.equal(session.getSnapshot().status, 'signed-out');
  assert.equal(browser.sessionStorage.getItem(tabStorageKey), null);
  assert.deepEqual(browser.publicNotifications, [{ selector, type: 'logout-pending' }, { selector, type: 'logout' }]);
});

test('local sign-out retains only a password replacement hint and late activity stays inert', async () => {
  const browser = storageFixture();
  const newSelector = randomUUID();
  const accepted = Promise.withResolvers();
  const identity = Promise.withResolvers();
  const attempts = [];
  const api = {
    async login(credentials, signal, previous) {
      attempts.push(previous);
      return attempts.length === 1 ? result : { ...result, token: 'new-admin-token', selector: newSelector };
    },
    identity: access => access === token ? Promise.resolve(user) : identity.promise,
    activity: () => accepted.promise,
    logout: async () => { throw error('unavailable'); },
  };
  let session = createAdminPersistentSession({ api, tabs: createAdminTabSession(browser) });
  await start({ session });
  await session.login(credentials);
  session.reportActivity();
  await settle();
  await session.logout();
  session.signOutLocally();
  accepted.resolve(900_000);
  await settle();
  assert.equal(session.getSnapshot().status, 'signed-out');
  assert.equal(session.getSnapshot().localSignOut, true);
  assert.deepEqual(JSON.parse(browser.sessionStorage.getItem(tabStorageKey)), { selector, status: 'abandoned' });
  session.stop();
  session = createAdminPersistentSession({ api, tabs: createAdminTabSession(browser) });
  await start({ session });
  assert.equal(session.getSnapshot().localSignOut, true);
  const login = session.login(credentials);
  await settle();
  assert.deepEqual(attempts, [undefined, selector]);
  assert.equal(session.getSnapshot().status, 'signing-in');
  identity.resolve(user);
  await login;
  assert.equal(session.getSnapshot().status, 'signed-in');
  assert.equal(browser.sessionStorage.getItem(tabStorageKey), newSelector);
});

test('storage fallback retires the active selector and invalid or read-only records never restore', () => {
  const browser = storageFixture();
  const tabs = createAdminTabSession(browser);
  tabs.save(selector);
  browser.blockWrites = true;
  tabs.block(selector, 'logout-pending');
  assert.equal(browser.sessionStorage.getItem(tabStorageKey), null);
  browser.blockWrites = false;
  tabs.save(selector);
  browser.blockWrites = true;
  browser.blockRemoval = true;
  tabs.block(selector, 'logout-pending');
  assert.equal(tabs.read(), undefined);
  browser.blockWrites = false;
  browser.blockRemoval = false;
  for (const bad of ['{"selector":"invalid","status":"abandoned"}', JSON.stringify({ selector, status: 'active' }),
    JSON.stringify({ selector, status: 'abandoned', extras: true }), 'corrupt']) {
    browser.sessionStorage.setItem(tabStorageKey, bad);
    assert.equal(tabs.read(), undefined);
    assert.equal(browser.sessionStorage.getItem(tabStorageKey), null);
  }
  tabs.save(selector);
  tabs.block(randomUUID(), 'logout-pending');
  assert.deepEqual(tabs.read(), { selector, status: 'active' });
});

test('pending notification locks only a matching context and discards delayed verification', async () => {
  const identity = Promise.withResolvers();
  const f = fixture({ saved: selector, overrides: { identity: () => identity.promise } });
  await start(f);
  f.receive(randomUUID(), 'logout-pending');
  assert.equal(f.state().status, 'restoring');
  f.receive(selector, 'logout-pending');
  identity.resolve(user);
  await settle();
  assert.equal(f.state().status, 'logout-failed');
  assert.equal(f.marker(), 'logout-pending');
  f.receive(selector, 'logout');
  assert.equal(f.state().status, 'signed-out');
});

test('a password response from an unmounted controller cannot replace a pending logout record', async () => {
  const browser = storageFixture();
  const passwordResponse = Promise.withResolvers();
  const api = { login: () => passwordResponse.promise, identity: async () => user };
  const session = createAdminPersistentSession({ api, tabs: createAdminTabSession(browser) });
  await start({ session });
  const login = session.login(credentials);
  const cancelledLogin = assert.rejects(login, { kind: 'cancelled' });
  session.stop();
  const tabs = createAdminTabSession(browser);
  tabs.block(selector, 'logout-pending');
  await start({ session });
  passwordResponse.resolve({ ...result, selector: randomUUID() });
  await cancelledLogin;
  assert.equal(session.getSnapshot().status, 'logout-failed');
  assert.deepEqual(tabs.read(), { selector, status: 'logout-pending' });
});

test('protected 401 revalidates the session without replaying writes or admitting revoked sessions', async () => {
  const f = fixture({ overrides: { request: async () => { throw error('unauthorized'); },
    status: async () => { throw error('unauthorized'); } } });
  await start(f);
  await f.session.login(credentials);
  await assert.rejects(f.session.request({ path: '/reports', method: 'POST', data: {} }), { kind: 'unauthorized' });
  await settle();
  assert.equal(f.state().status, 'signed-out');
  assert.equal(f.calls.filter(([method]) => method === 'request').length, 1);
  assert.equal(f.calls.filter(([method]) => method === 'refresh').length, 0);
});

test('persistent transport confines cookies and selector headers to the approved Admin endpoints', async () => {
  const requests = [];
  const origin = 'https://admin.example.test';
  const encoded = Buffer.from(JSON.stringify({ sid: randomUUID(), sub: user.id, userId: user.id,
    role: user.role, aud: 'fitpod-admin', iat: 2000, exp: 2900 })).toString('base64url');
  const accessToken = 'header.' + encoded + '.signature';
  const data = {
    '/auth/login': { accessToken, user, tokenType: 'Bearer', expiresIn: 900, tabSelector: selector, idleExpiresAt: new Date(2_900_000).toISOString() },
    '/auth/me': user,
    '/auth/activity': { serverTime: new Date(2000).toISOString(), idleExpiresAt: new Date(902_000).toISOString() },
  };
  data['/auth/refresh'] = data['/auth/login'];
  const adapter = async config => {
    requests.push(config);
    const path = new URL(config.url).pathname.replace('/api/admin', '');
    const status = ['/auth/session', '/auth/logout'].includes(path) ? 204 : 200;
    return { status, data: { success: true, data: data[path] } };
  };
  const transport = createPortalTransport('admin', { origin, persistentAdmin: true, adapter });
  const cafeRequests = [];
  const cafeTransport = createPortalTransport('cafe', { origin, adapter: async config => {
    cafeRequests.push(config);
    return { status: 200, data: { success: true, data: [] } };
  } });
  const api = createAdminAuthApi(transport, { persistent: true, cafeTransport });
  const signal = new AbortController().signal;
  await api.login(credentials, signal, selector);
  await api.status(selector, signal);
  await api.refresh(selector, signal);
  await api.identity(accessToken, signal);
  await api.activity('continue', accessToken, selector, signal);
  await api.request({ path: '/bookings/export.csv', responseType: 'blob', signal }, accessToken);
  await api.request({ namespace: 'cafe', path: '/admin/items', signal }, accessToken);
  await api.logout(undefined, signal, selector);
  await api.logout(accessToken, signal, selector);
  assert.deepEqual(requests.map(r => r.withCredentials), [true, true, true, false, false, false, true, false]);
  assert.deepEqual(requests.map(r => r.headers.has('X-FitPod-Tab')), [true, true, true, false, true, false, true, true]);
  assert.ok(requests.every(r => r.fetchOptions.redirect === 'error' && r.signal === signal));
  assert.equal(requests[5].responseType, 'blob');
  assert.equal(cafeRequests[0].url, `${origin}/api/cafe/admin/items`);
  assert.equal(cafeRequests[0].headers.get('Authorization'), `Bearer ${accessToken}`);
  assert.equal(cafeRequests[0].withCredentials, false);
  assert.equal(cafeRequests[0].headers.has('X-FitPod-Tab'), false);
  assert.throws(() => api.request({ path: '/auth/refresh' }, accessToken), { kind: 'configuration' });
  const crossOrigin = createPortalTransport('admin', { origin, persistentAdmin: true, configuredUrl: 'https://other.example.test', adapter });
  await assert.rejects(crossOrigin({ path: '/auth/me' }, accessToken), { kind: 'configuration' });
  assert.throws(() => createPortalTransport('cafe', { origin, persistentAdmin: true, adapter }), { kind: 'configuration' });
  const legacy = createAdminAuthApi(async () => ({ status: 200, data: { success: true, data: data['/auth/login'] } }));
  await assert.rejects(legacy.login(credentials), { kind: 'response' });
  const disabledBackend = createAdminAuthApi(async () => ({ status: 200, data: { success: true, data: {
    accessToken: token, user, tokenType: 'Bearer', expiresIn: 900,
  } } }), { persistent: true });
  await assert.rejects(disabledBackend.login(credentials), { kind: 'response' });
});
