import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, readFile, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { createRequire } from 'node:module';
import { randomBytes } from 'node:crypto';
import { createServer } from 'vite';
import { checkBookingBrowser, mountBookingBrowserFixture } from './fixtures/adminBookingBrowser.mjs';

const binary = process.env.FITPOD_CHROME_BINARY;
if (!binary) throw new Error('Set FITPOD_CHROME_BINARY to a locally installed Chromium browser.');
const shared = process.env.FITPOD_ADMIN_BROWSER_MODE === 'browser-v1';
const persistent = shared || process.env.FITPOD_ADMIN_BROWSER_MODE === 'postgres';
const verifyReporting = shared && process.env.FITPOD_VERIFY_BOOKING_UI === '1';
const user = { id: '0ed01532-b67a-4800-abd4-7931893d4c77', userType: 'STAFF', role: 'ADMIN',
  name: 'Fixture Operator', email: 'operator@example.invalid', employeeCode: 'FIXTURE' };
const token = 'browser.fixture.signature';
const password = 'browser fixture password';
const widths = [320, 390, 768, 1024, 1440];
const calls = [];
let loginStatus = 200;
let logoutStatus = 503;
let dropLogoutAcknowledgement = false;
let holdIdentity;
let holdRefresh;
let rejectIdentityOnce = false;
const temp = await realpath(tmpdir());
const profile = await mkdtemp(join(temp, 'fitpod-admin-browser-'));
let server;
let browser;
let socket;
let browserControl;
let pg;
let reportingFixture;
const fixtureCleanup = [];

async function waitFor(check, message) {
  for (let count = 0; count < 240; count++) {
    const result = await check();
    if (result) return result;
    await delay(75);
  }
  throw new Error(message);
}

async function mockApi(req, res, next) {
  if (!req.url.startsWith('/api/')) return next();
  const path = req.url.split('?', 1)[0];
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  calls.push({ path, method: req.method, authorization: req.headers.authorization, body: Buffer.concat(chunks).toString() });
  let status = 404;
  let data;
  if (path === '/api/admin/auth/login') {
    status = loginStatus;
    data = { accessToken: token, tokenType: 'Bearer', expiresIn: 900, user };
    if (status === 429) res.setHeader('Retry-After', '2');
  } else if (path === '/api/admin/auth/me' && req.headers.authorization === 'Bearer ' + token) {
    if (holdIdentity) await holdIdentity.promise;
    status = 200;
    data = user;
  } else if (path === '/api/admin/auth/logout' && req.headers.authorization === 'Bearer ' + token) {
    status = logoutStatus;
    data = null;
  }
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({ success: status === 200, data: status === 200 ? data : null }));
}

try {
  let postgresMiddleware;
  server = await createServer({ envDir: false, cacheDir: join(profile, 'vite-cache'), define: { 'import.meta.env.VITE_API_URL': '"/api"',
    'import.meta.env.VITE_ADMIN_PERSISTENT_SESSION_PROTOCOL': JSON.stringify(shared ? 'browser-v1' : 'tab-v1'),
    'import.meta.env.VITE_ADMIN_PERSISTENT_SESSIONS_ENABLED': JSON.stringify(String(persistent)) },
  plugins: [{ name: 'staff-browser-fixture', configureServer(vite) {
    vite.middlewares.use((req, res, next) =>
      persistent ? (postgresMiddleware?.(req, res, next) ?? undefined) : mockApi(req, res, next));
  } }], server: { host: persistent ? 'localhost' : '127.0.0.1', port: 0, hmr: false } });
  await server.listen();
  const origin = 'http://' + (persistent ? 'localhost' : '127.0.0.1') + ':' + server.httpServer.address().port;
  if (persistent) {
    const fromBackend = createRequire(new URL('../../backend/package.json', import.meta.url));
    const { pgBin, startFixtureDatabase } = fromBackend('./tests/fixtures/staffSessionPostgres.js');
    if (!pgBin) throw new Error('Set FITPOD_STAFF_SESSION_PG_BIN to run the disposable PostgreSQL browser test.');
    pg = await startFixtureDatabase({ after: teardown => fixtureCleanup.push(teardown) });
    await pg.query("INSERT INTO public.roles VALUES (1,'ADMIN')");
    const bcrypt = fromBackend('bcryptjs');
    await pg.query(`INSERT INTO public.users VALUES ($1,'STAFF','ACTIVE',NULL,$2,$3,$4)`,
      [user.id, user.name, user.email, await bcrypt.hash(password, 4)]);
    await pg.query('INSERT INTO public.staff_profiles VALUES ($1,1,$2)', [user.id, user.employeeCode]);
    const express = fromBackend('express');
    const app = express();
    const { createStaffAuthRouter } = fromBackend('./src/routes/staffAuthRoutes.js');
    const { createAdminPersistentSessions } = fromBackend('./src/config/adminPersistentSessions.js');
    app.locals.staffAuthorization = { signingKey: randomBytes(32) };
    const cutover = createAdminPersistentSessions(pg, app.locals.staffAuthorization, {
      NODE_ENV: 'development', ADMIN_PERSISTENT_SESSIONS_ENABLED: 'true', ADMIN_SESSION_ORIGIN: origin,
      ADMIN_PERSISTENT_SESSION_PROTOCOL: shared ? 'browser-v1' : 'tab-v1',
    });
    app.locals.adminPersistentSessions = cutover;
    app.use(async (req, res, next) => {
      const selector = req.headers['x-fitpod-tab'];
      calls.push({ path: req.path, cookie: Boolean(req.headers.cookie), bearer: Boolean(req.headers.authorization), tab: Boolean(selector),
        selector, sessionRef: req.headers['x-fitpod-session-ref'] });
      if (req.path === '/api/admin/auth/me') {
        if (holdIdentity) await holdIdentity.promise;
        if (rejectIdentityOnce) {
          rejectIdentityOnce = false;
          return res.status(503).json({ success: false });
        }
      }
      if (req.path === '/api/admin/auth/refresh' && holdRefresh) await holdRefresh.promise;
      if (req.path === '/api/admin/auth/logout' && logoutStatus === 503) return res.status(503).json({ success: false });
      if (req.path === '/api/admin/auth/logout' && dropLogoutAcknowledgement) {
        const end = res.end;
        res.end = function (...args) {
          if (this.statusCode === 204) {
            dropLogoutAcknowledgement = false;
            // Model a proxy losing the successful upstream response after the commit.
            // Return a deterministic downstream failure so the browser cannot retry it implicitly.
            this.statusCode = 503;
            this.removeHeader('Set-Cookie');
            return end.call(this);
          }
          return end.apply(this, args);
        };
      }
      return next();
    });
    const next = (req, res, forward) => forward();
    app.use('/api', createStaffAuthRouter(next, next, cutover));
    if (verifyReporting) reportingFixture = mountBookingBrowserFixture(app, fromBackend);
    postgresMiddleware = (req, res, next) => req.url.startsWith('/api/') ? app(req, res, next) : next();
  }
  browser = spawn(binary, ['--headless=new', '--disable-gpu', '--disable-background-networking', '--no-first-run',
    '--no-default-browser-check', '--disable-popup-blocking', '--remote-debugging-port=0', '--user-data-dir=' + profile, 'about:blank'],
  { windowsHide: true, stdio: 'ignore' });
  await once(browser, 'spawn');
  const activePort = await waitFor(() => readFile(join(profile, 'DevToolsActivePort'), 'utf8').catch(() => null), 'Chrome did not start');
  const port = activePort.split(/\r?\n/, 1)[0];
  const pages = await (await fetch('http://127.0.0.1:' + port + '/json/list', { signal: AbortSignal.timeout(5000) })).json();
  socket = new WebSocket(pages.find(page => page.type === 'page').webSocketDebuggerUrl);
  await once(socket, 'open', { signal: AbortSignal.timeout(5000) });

  let sequence = 0;
  const pending = new Map();
  const diagnostics = [];
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const id = ++sequence;
    const timer = setTimeout(() => {
      pending.delete(id);
      reject(new Error('Chromium did not answer ' + method));
    }, 5000);
    pending.set(id, { resolve, reject, timer });
    socket.send(JSON.stringify({ id, method, params }));
  });
  socket.addEventListener('message', ({ data }) => {
    const event = JSON.parse(data);
    if (event.id) {
      const handler = pending.get(event.id);
      if (!handler) return;
      pending.delete(event.id);
      clearTimeout(handler.timer);
      if (event.error) handler.reject(new Error(event.error.message));
      else handler.resolve(event.result);
    } else if (event.method === 'Fetch.requestPaused') {
      const { requestId, request } = event.params;
      const resolution = request.url.startsWith(origin + '/')
        ? send('Fetch.continueRequest', { requestId }) : send('Fetch.failRequest', { requestId, errorReason: 'BlockedByClient' });
      resolution.catch(() => {});
    } else if (event.method === 'Runtime.consoleAPICalled' || event.method === 'Runtime.exceptionThrown') {
      diagnostics.push(event.params);
    }
  });

  await send('Page.enable');
  await send('Runtime.enable');
  await send('Fetch.enable');
  async function evaluate(expression) {
    const { result, exceptionDetails } = await send('Runtime.evaluate', { expression, returnByValue: true });
    if (exceptionDetails) throw new Error('Browser evaluation failed: ' + result.description);
    return result.value;
  }
  const waitForText = text => waitFor(() => evaluate('document.body?.innerText.includes(' + JSON.stringify(text) + ')'), 'Missing UI: ' + text);
  const navigate = path => send('Page.navigate', { url: origin + path });
  async function reload() {
    const loaded = Promise.withResolvers();
    const onMessage = ({ data }) => {
      if (JSON.parse(data).method === 'Page.loadEventFired') loaded.resolve();
    };
    socket.addEventListener('message', onMessage);
    const timeout = setTimeout(() => loaded.reject(new Error('Chrome did not finish reloading')), 10_000);
    try {
      await Promise.all([send('Page.reload'), loaded.promise]);
    } finally {
      clearTimeout(timeout);
      socket.removeEventListener('message', onMessage);
    }
  }
  async function assertWidths() {
    for (const width of widths) {
      await send('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: false });
      const sizes = await evaluate('[window.innerWidth, document.documentElement.scrollWidth]');
      assert.equal(sizes[0], width);
      assert.ok(sizes[1] <= width, 'Horizontal overflow at ' + width + 'px');
      assert.ok(await evaluate('!document.querySelector("dialog") || (() => { const r = document.querySelector("dialog").getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && r.height > 0; })()'),
        'Dialog overflow at ' + width + 'px');
    }
  }
  function submit(inspect = evaluate) {
    const fields = JSON.stringify({ 'admin-email': user.email, 'admin-password': password });
    return inspect('(' + ((values) => {
      const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
      for (const [id, value] of Object.entries(values)) {
        const input = document.getElementById(id);
        set.call(input, value);
        input.dispatchEvent(new Event('input', { bubbles: true }));
      }
      document.querySelector('button[type=submit]').click();
    }).toString() + ')(' + fields + ')');
  }
  const clickText = text => evaluate('Array.from(document.querySelectorAll("button")).find(button => button.textContent.trim() === '
    + JSON.stringify(text) + ')?.click()');

  async function attachPage(targetId, command = send, connection = socket) {
    const attach = await command('Target.attachToTarget', { targetId });
    return async expression => {
      const id = ++sequence;
      const response = Promise.withResolvers();
      const listener = ({ data }) => {
        const event = JSON.parse(data);
        if (event.method !== 'Target.receivedMessageFromTarget' || event.params.sessionId !== attach.sessionId) return;
        const child = JSON.parse(event.params.message);
        if (child.id === id) response.resolve(child.result?.result?.value);
      };
      connection.addEventListener('message', listener);
      try {
        await command('Target.sendMessageToTarget', { sessionId: attach.sessionId,
          message: JSON.stringify({ id, method: 'Runtime.evaluate', params: { expression, returnByValue: true } }) });
        return await Promise.race([response.promise, delay(4000).then(() => null)]);
      } finally { connection.removeEventListener('message', listener); }
    };
  }

  if (shared) {
    const history = 'JSON.parse(localStorage.getItem("fitpod.admin.browser-v1.enrollment"))?.sessionRef ?? null';
    const booking = 'document.body?.innerText.includes("Booking Management")';
    const pendingLogout = 'document.body?.innerText.includes("Server sign-out could not be confirmed")';
    const warning = 'Boolean(document.querySelector("dialog")?.open)';
    const count = operation => calls.filter(call => call.path === '/api/admin/auth/' + operation).length;
    const open = async () => {
      const target = await send('Target.createTarget', { url: origin + '/admin/bookings', background: true });
      return { target, inspect: await attachPage(target.targetId) };
    };
    await navigate('/admin/bookings');
    await waitForText('Sign In to Admin Portal');
    await assertWidths();
    holdIdentity = Promise.withResolvers();
    await submit();
    await waitFor(() => count('me') > 0, 'Shared login omitted identity verification');
    assert.equal(await evaluate(booking), false);
    assert.equal(await evaluate(history), null);
    holdIdentity.resolve();
    holdIdentity = null;
    await waitForText('Booking Management');
    await assertWidths();
    if (reportingFixture) await checkBookingBrowser({ evaluate, clickText, waitForText, assertWidths, waitFor }, reportingFixture);
    const ref = await evaluate(history);
    assert.match(ref, /^[0-9a-f-]{36}$/);
    const cookies = (await send('Network.getCookies', { urls: [origin] })).cookies;
    assert.ok(cookies.some(cookie => cookie.name === '__Host-fitpod-admin-browser-refresh'
      && cookie.httpOnly && cookie.secure && cookie.sameSite === 'Strict' && cookie.session));
    assert.equal(await evaluate('document.cookie.includes("fitpod")'), false);
    assert.deepEqual(await evaluate('Object.keys(sessionStorage)'), []);

    holdRefresh = Promise.withResolvers();
    const starting = count('refresh');
    const other = await open();
    await waitFor(() => count('refresh') > starting, 'New tab did not begin restoration');
    const simultaneous = await open();
    await waitFor(() => simultaneous.inspect('document.body?.innerText.includes("Checking your Admin session")'),
      'Second tab did not enter restoration');
    assert.equal(count('refresh'), starting + 1);
    assert.equal(await other.inspect(booking), false);
    holdRefresh.resolve();
    holdRefresh = null;
    for (const peer of [other, simultaneous]) {
      await waitFor(() => peer.inspect(booking), 'Independent tab failed to restore shared authentication');
      assert.equal(await peer.inspect(history), ref);
    }
    const beforeReloads = count('refresh');
    const beforeIdentities = count('me');
    holdIdentity = Promise.withResolvers();
    await Promise.all([reload(), other.inspect('location.reload()'), simultaneous.inspect('location.reload()')]);
    await waitFor(() => count('me') >= beforeIdentities + 3, 'Concurrent reloads did not verify fresh identities');
    assert.equal(await evaluate(booking), false);
    await assertWidths();
    for (const peer of [other, simultaneous]) assert.equal(await peer.inspect(booking), false);
    holdIdentity.resolve();
    holdIdentity = null;
    for (const peer of [other, simultaneous]) {
      await waitFor(() => peer.inspect(booking), 'Reloaded tab did not restore');
      assert.equal(await peer.inspect(history), ref);
    }
    await waitForText('Booking Management');
    assert.equal(count('refresh'), beforeReloads + 3);
    assert.equal(count('login'), 1);
    assert.ok(calls.filter(call => call.path === '/api/admin/auth/me').every(call => call.bearer && !call.cookie));
    assert.ok(calls.every(call => !call.tab));
    const devTools = await (await fetch('http://127.0.0.1:' + port + '/json/version')).json();
    browserControl = new WebSocket(devTools.webSocketDebuggerUrl);
    await once(browserControl, 'open', { signal: AbortSignal.timeout(5000) });
    const control = (method, params = {}) => new Promise((resolve, reject) => {
      const id = ++sequence;
      const listener = ({ data }) => {
        const event = JSON.parse(data);
        if (event.id !== id) return;
        clearTimeout(timeout);
        browserControl.removeEventListener('message', listener);
        if (event.error) reject(new Error(event.error.message));
        else resolve(event.result);
      };
      const timeout = setTimeout(() => {
        browserControl.removeEventListener('message', listener);
        reject(new Error('Chrome browser context command timed out'));
      }, 5000);
      browserControl.addEventListener('message', listener);
      browserControl.send(JSON.stringify({ id, method, params }));
    });
    const { browserContextId } = await control('Target.createBrowserContext', { disposeOnDetach: true });
    const separate = await control('Target.createTarget', { url: origin + '/admin/bookings', browserContextId, background: true });
    const inspectSeparate = await attachPage(separate.targetId, control, browserControl);
    await waitFor(() => inspectSeparate('document.body?.innerText.includes("Sign In to Admin Portal")'),
      'Isolated Chrome context inherited profile authentication');
    assert.equal(await inspectSeparate(history), null);
    await submit(inspectSeparate);
    await waitFor(() => inspectSeparate(booking), 'Different profile did not sign in independently');
    const separateRef = await inspectSeparate(history);
    assert.match(separateRef, /^[0-9a-f-]{36}$/);
    assert.notEqual(separateRef, ref);
    await send('Target.closeTarget', { targetId: simultaneous.target.targetId });
    assert.equal(await evaluate(booking), true);

    rejectIdentityOnce = true;
    await reload();
    await waitForText('Admin session temporarily unavailable');
    assert.equal(await evaluate(booking), false);
    await assertWidths();
    assert.equal(await inspectSeparate(booking), true);
    await clickText('Retry session');
    await waitForText('Booking Management');

    await pg.query(`WITH t AS (SELECT clock_timestamp() AS stamp)
      UPDATE public.staff_sessions s SET created_at=stamp-interval '1 day', last_activity_at=stamp-interval '14 minutes',
        idle_expires_at=stamp+interval '1 minute' FROM t WHERE s.id=$1`, [ref]);
    await send('Page.addScriptToEvaluateOnNewDocument', { source: "Object.defineProperty(window, 'BroadcastChannel', { value: undefined, configurable: true });" });
    await reload();
    await waitForText('Session Expiring');
    await assertWidths();
    await other.inspect('location.reload()');
    await waitFor(() => other.inspect(warning), 'Peer warning did not reflect the shared deadline');
    assert.equal(await evaluate('document.activeElement.textContent'), 'Continue Session');
    await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
    await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
    assert.equal(await evaluate(warning), true);
    await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
    await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
    assert.equal(await evaluate('document.activeElement.textContent'), 'Sign Out');
    const activityBefore = count('activity');
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 10, y: 20 });
    assert.equal(count('activity'), activityBefore);
    await clickText('Continue Session');
    await waitFor(() => evaluate('!document.querySelector("dialog")'), 'Continue did not dismiss warning');
    await waitFor(() => other.inspect(`!${warning} && ${booking}`), 'Peer did not synchronize accepted activity');
    const deadline = await pg.query("SELECT idle_expires_at - last_activity_at = interval '15 minutes' AS exact FROM public.staff_sessions WHERE id=$1", [ref]);
    assert.equal(deadline.rows[0].exact, true);

    const beforePendingIdentity = count('me');
    holdIdentity = Promise.withResolvers();
    const restoringPeer = await open();
    await waitFor(() => count('me') > beforePendingIdentity, 'Peer did not begin identity verification');
    assert.equal(await restoringPeer.inspect(booking), false);
    await other.inspect('Array.from(document.querySelectorAll("button")).find(button => button.textContent.trim() === "Logout").click()');
    await waitForText('Server sign-out could not be confirmed');
    await assertWidths();
    await waitFor(() => other.inspect(pendingLogout), 'Initiating tab did not remain locked');
    await waitFor(() => restoringPeer.inspect(pendingLogout), 'Restoring tab did not observe logout');
    holdIdentity.resolve();
    holdIdentity = null;
    assert.equal(await restoringPeer.inspect(booking), false);
    await send('Target.closeTarget', { targetId: restoringPeer.target.targetId });
    const pendingPeer = await open();
    await waitFor(() => pendingPeer.inspect(pendingLogout), 'New tab reopened a family with unconfirmed logout');
    assert.equal(await pendingPeer.inspect(booking), false);
    await reload();
    await waitForText('Server sign-out could not be confirmed');

    logoutStatus = 204;
    dropLogoutAcknowledgement = true;
    const beforeRetry = count('logout');
    await clickText('Retry server sign-out');
    await waitFor(() => count('logout') > beforeRetry, 'Lost-response simulation did not dispatch');
    await waitForText('Server sign-out could not be confirmed');
    assert.equal((await pg.query('SELECT revocation_reason FROM public.staff_sessions WHERE id=$1', [ref])).rows[0].revocation_reason, 'logout');
    await clickText('Retry server sign-out');
    await waitForText('Sign In to Admin Portal');
    for (const peer of [other, pendingPeer]) {
      await waitFor(() => peer.inspect('document.body?.innerText.includes("Sign In to Admin Portal")'), 'Peer remained protected after logout');
      await send('Target.closeTarget', { targetId: peer.target.targetId });
    }
    assert.equal(await evaluate(history), null);
    assert.equal(await inspectSeparate(booking), true);
    assert.equal((await pg.query('SELECT revoked_at FROM public.staff_sessions WHERE id=$1', [separateRef])).rows[0].revoked_at, null);
    await control('Target.disposeBrowserContext', { browserContextId });

    await submit();
    await waitForText('Booking Management');
    const expiringRef = await evaluate(history);
    await send('Page.bringToFront');
    await pg.query(`WITH t AS (SELECT clock_timestamp() AS stamp)
      UPDATE public.staff_sessions s SET created_at=stamp-interval '1 day', last_activity_at=stamp-interval '16 minutes',
        idle_expires_at=stamp-interval '1 minute' FROM t WHERE s.id=$1`, [expiringRef]);
    await evaluate('(() => { const now = Date.now; Date.now = () => now() + 901000; window.dispatchEvent(new Event("focus")); Date.now = now; })()');
    await waitForText('Your session has expired due to inactivity.');
    assert.equal(await evaluate(booking), false);
    await send('Page.addScriptToEvaluateOnNewDocument', { source: "Object.defineProperty(navigator, 'locks', { value: undefined, configurable: true });" });
    const rotationsBeforeBlockedReload = count('refresh');
    await reload();
    await waitForText('Enable browser storage and use a browser with Web Locks');
    await assertWidths();
    assert.equal(await evaluate(booking), false);
    assert.equal(count('refresh'), rotationsBeforeBlockedReload);
    assert.ok(calls.filter(({ path }) => path.startsWith('/api/admin/bookings')).every(call => call.bearer && !call.cookie));
    assert.ok(!JSON.stringify(diagnostics).includes(password));
    console.log('Shared Chrome + disposable PostgreSQL verification passed at ' + widths.join(', ') + 'px.');
  } else if (persistent) {
    await navigate('/admin/bookings?focus=calendar');
    await waitForText('Sign In to Admin Portal');
    await assertWidths();
    holdIdentity = Promise.withResolvers();
    await submit();
    await waitFor(() => calls.some(call => call.path === '/api/admin/auth/me'), 'Persistent login did not verify identity');
    assert.equal(await evaluate('location.pathname'), '/admin/login');
    assert.equal(await evaluate('document.body.innerText.includes("Booking Management")'), false);
    holdIdentity.resolve();
    holdIdentity = null;
    await waitForText('Booking Management');
    await assertWidths();
    const selector = await evaluate('sessionStorage.getItem("fitpod.admin.tab")');
    assert.match(selector, /^[0-9a-f-]{36}$/);
    assert.equal(await evaluate('document.cookie.includes("__Host-fitpod-admin-refresh-")'), false);
    assert.deepEqual(await evaluate('[Object.keys(localStorage), Object.values(sessionStorage)]'), [[], [selector]]);
    const cookies = await send('Network.getCookies', { urls: [origin] });
    assert.ok(cookies.cookies.some(c => c.name === '__Host-fitpod-admin-refresh-' + selector && c.httpOnly
      && c.secure && c.sameSite === 'Strict' && c.session));

    await reload();
    await waitFor(() => calls.some(call => call.path === '/api/admin/auth/refresh'), 'Same-tab reload did not invoke refresh');
    await waitForText('Booking Management');
    assert.equal(await evaluate('sessionStorage.getItem("fitpod.admin.tab")'), selector);
    assert.equal(calls.filter(call => call.path === '/api/admin/auth/refresh').length, 1);
    assert.ok(calls.some(call => call.path === '/api/admin/auth/session' && call.cookie && call.tab && !call.bearer));
    assert.ok(calls.filter(call => call.path === '/api/admin/auth/me').every(call => !call.cookie && call.bearer && !call.tab));

    const otherTab = await send('Target.createTarget', { url: origin + '/admin/bookings', background: true });
    const inspectOther = await attachPage(otherTab.targetId);
    await waitFor(() => inspectOther('location.pathname === "/admin/login" && document.body.innerText.includes("Sign In to Admin Portal")'), 'New tab inherited authentication');
    assert.equal(await inspectOther('sessionStorage.getItem("fitpod.admin.tab")'), null);
    await inspectOther('(' + ((values) => {
      const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
      for (const [id, value] of Object.entries(values)) {
        const input = document.getElementById(id);
        set.call(input, value);
        input.dispatchEvent(new Event('input', { bubbles: true }));
      }
      document.querySelector('button[type=submit]').click();
    }).toString() + ')(' + JSON.stringify({ 'admin-email': user.email, 'admin-password': password }) + ')');
    await waitFor(() => inspectOther('document.body.innerText.includes("Booking Management")'), 'Independent tab did not sign in');
    const independentSelector = await inspectOther('sessionStorage.getItem("fitpod.admin.tab")');
    assert.match(independentSelector, /^[0-9a-f-]{36}$/);
    assert.notEqual(independentSelector, selector);
    const multipleCookies = await send('Network.getCookies', { urls: [origin] });
    assert.ok([selector, independentSelector].every(tab => multipleCookies.cookies.some(c => c.name === '__Host-fitpod-admin-refresh-' + tab)));

    const beforePopup = await send('Target.getTargets');
    assert.equal(await evaluate('Boolean(window.open("/admin/bookings?openerFixture=1", "_blank"))'), true);
    const popup = await waitFor(async () => {
      const { targetInfos } = await send('Target.getTargets');
      return targetInfos.find(info => info.type === 'page' &&
        !beforePopup.targetInfos.some(old => old.targetId === info.targetId));
    }, 'Chrome did not open the opener fixture tab');
    const inspectPopup = await attachPage(popup.targetId);
    await waitFor(() => inspectPopup('location.pathname === "/admin/login" && document.body.innerText.includes("Sign In to Admin Portal")'),
      'An opener-linked tab inherited authentication');
    assert.deepEqual(await inspectPopup('[sessionStorage.getItem("fitpod.admin.tab"), Boolean(window.opener)]'), [null, false]);
    await send('Target.closeTarget', { targetId: popup.targetId });
    await send('Page.bringToFront');

    await pg.query(`WITH t AS (SELECT clock_timestamp() AS stamp)
      UPDATE public.staff_sessions s SET created_at=stamp-interval '1 day', last_activity_at=stamp-interval '14 minutes',
        idle_expires_at=stamp+interval '1 minute' FROM t WHERE s.tab_selector=$1`, [selector]);
    await reload();
    await waitForText('Session Expiring');
    await assertWidths();
    assert.equal(await evaluate('document.activeElement.textContent'), 'Continue Session');
    await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
    assert.equal(await evaluate('document.querySelector("dialog").open'), true);
    const activityCount = () => calls.filter(call => call.path === '/api/admin/auth/activity').length;
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 10, y: 20 });
    assert.equal(activityCount(), 0);
    await clickText('Continue Session');
    await waitFor(() => evaluate('!document.querySelector("dialog")'), 'Continue did not dismiss warning');
    assert.equal(activityCount(), 1);
    const deadline = await pg.query('SELECT idle_expires_at - last_activity_at = interval \'15 minutes\' AS valid FROM public.staff_sessions WHERE tab_selector=$1', [selector]);
    assert.equal(deadline.rows[0].valid, true);
    assert.ok(calls.filter(call => call.path === '/api/admin/auth/activity').every(call => call.bearer && call.tab && !call.cookie));
    await waitForText('Booking Management');
    await clickText('Logout');
    await waitForText('Server sign-out could not be confirmed');
    assert.equal(await evaluate('document.body.innerText.includes("Booking Management")'), false);
    const noRestoreRequests = () => calls.filter(call => call.selector === selector &&
      ['/api/admin/auth/refresh', '/api/admin/auth/session'].includes(call.path)).length;
    const restoreRequestsBefore = noRestoreRequests();
    await evaluate('history.replaceState({ ...history.state, fixture: true }, "")');
    await reload();
    await waitForText('Server sign-out could not be confirmed');
    assert.deepEqual(await evaluate('JSON.parse(sessionStorage.getItem("fitpod.admin.tab"))'), { selector, status: 'logout-pending' });
    const lockedHistory = await send('Page.getNavigationHistory');
    await navigate('/login');
    await waitFor(() => evaluate('location.pathname === "/login"'), 'Public route did not load');
    await send('Page.navigateToHistoryEntry', { entryId: lockedHistory.entries[lockedHistory.currentIndex].id });
    await waitForText('Server sign-out could not be confirmed');
    const afterBack = await send('Page.getNavigationHistory');
    const forward = afterBack.entries[afterBack.currentIndex + 1];
    assert.ok(forward);
    await send('Page.navigateToHistoryEntry', { entryId: forward.id });
    await waitFor(() => evaluate('location.pathname === "/login"'), 'Public forward route did not load');
    await navigate('/admin/users');
    await waitForText('Server sign-out could not be confirmed');
    assert.equal(await evaluate('location.pathname'), '/admin/users');
    assert.equal(noRestoreRequests(), restoreRequestsBefore);
    const beforeRetry = await pg.query('SELECT revoked_at FROM public.staff_sessions WHERE tab_selector=$1', [selector]);
    assert.equal(beforeRetry.rows[0].revoked_at, null);

    logoutStatus = 204;
    dropLogoutAcknowledgement = true;
    const logoutCount = () => calls.filter(call => call.path === '/api/admin/auth/logout' && call.selector === selector).length;
    const attemptsBefore = logoutCount();
    await clickText('Retry server sign-out');
    await waitFor(() => logoutCount() > attemptsBefore, 'Lost-response logout request did not start');
    await waitForText('Server sign-out could not be confirmed');
    const committed = await pg.query('SELECT revocation_reason FROM public.staff_sessions WHERE tab_selector=$1', [selector]);
    assert.equal(committed.rows[0].revocation_reason, 'logout');
    await reload();
    await waitForText('Server sign-out could not be confirmed');
    const retryAttempts = logoutCount();
    await clickText('Retry server sign-out');
    await waitFor(() => logoutCount() > retryAttempts, 'Confirmed retry did not reach the server');
    await waitForText('Sign In to Admin Portal');
    const ended = await pg.query('SELECT revocation_reason FROM public.staff_sessions WHERE tab_selector=$1', [selector]);
    assert.equal(ended.rows[0].revocation_reason, 'logout');
    assert.equal(await evaluate('sessionStorage.getItem("fitpod.admin.tab")'), null);
    const cleared = await send('Network.getCookies', { urls: [origin] });
    assert.ok(!cleared.cookies.some(c => c.name.endsWith(selector)));
    assert.ok(cleared.cookies.some(c => c.name.endsWith(independentSelector)));
    assert.equal(await inspectOther('document.body.innerText.includes("Booking Management")'), true);
    const independent = await pg.query('SELECT revoked_at FROM public.staff_sessions WHERE tab_selector=$1', [independentSelector]);
    assert.equal(independent.rows[0].revoked_at, null);
    await send('Target.closeTarget', { targetId: otherTab.targetId });
    await navigate('/admin/bookings');
    await waitForText('Sign In to Admin Portal');
    await submit();
    await waitForText('Booking Management');
    const abandoned = await evaluate('sessionStorage.getItem("fitpod.admin.tab")');
    assert.notEqual(abandoned, selector);
    logoutStatus = 503;
    await clickText('Logout');
    await waitForText('Server sign-out could not be confirmed');
    await clickText('Sign out locally');
    await waitForText('Server sign-out is still unconfirmed.');
    await reload();
    await waitForText('Server sign-out is still unconfirmed.');
    const abandonedBefore = await pg.query('SELECT revoked_at FROM public.staff_sessions WHERE tab_selector=$1', [abandoned]);
    assert.equal(abandonedBefore.rows[0].revoked_at, null);
    await submit();
    await waitForText('Booking Management');
    const replaced = await pg.query('SELECT revocation_reason FROM public.staff_sessions WHERE tab_selector=$1', [abandoned]);
    assert.equal(replaced.rows[0].revocation_reason, 'logout');
    assert.notEqual(await evaluate('sessionStorage.getItem("fitpod.admin.tab")'), abandoned);
    await evaluate('(() => { const now = Date.now; Date.now = () => now() + 901000; window.dispatchEvent(new Event("focus")); Date.now = now; })()');
    await waitForText('Your session has expired due to inactivity.');
    assert.equal(await evaluate('sessionStorage.getItem("fitpod.admin.tab")'), null);

    await send('Page.addScriptToEvaluateOnNewDocument', { source: `
      Object.defineProperty(navigator, 'locks', { configurable: true, value: undefined });
      Object.defineProperty(window, 'BroadcastChannel', { configurable: true, value: undefined });
      Object.defineProperty(window, 'sessionStorage', { configurable: true, get() { throw new DOMException('Fixture blocked storage', 'SecurityError'); } });
    ` });
    await navigate('/admin/bookings');
    await waitForText('Sign In to Admin Portal');
    await submit();
    await waitForText('Booking Management');
    await reload();
    await waitForText('Sign In to Admin Portal');
    assert.equal(await evaluate('document.body.innerText.includes("Booking Management")'), false);
    assert.ok(calls.filter(({ path }) => path.startsWith('/api/admin/bookings')).every(call => call.bearer && !call.cookie));
    assert.ok(!JSON.stringify(diagnostics).includes(password));
    console.log('Chrome + disposable PostgreSQL verification passed at ' + widths.join(', ') + 'px for login, Booking and session warning.');
  } else {
  await navigate('/admin/users/nested');
  await waitForText('Sign In to Admin Portal');
  assert.equal(await evaluate('location.pathname'), '/admin/login');
  assert.equal(await evaluate('history.state.usr.returnTo'), '/admin/users/nested');
  await assertWidths();
  assert.equal(await evaluate('document.querySelector("label[for=admin-email]").textContent'), 'Email');
  await evaluate('document.querySelector("button[aria-pressed]").click()');
  assert.equal(await evaluate('document.getElementById("admin-password").type'), 'text');
  await evaluate('document.querySelector("button[aria-pressed]").click()');
  assert.equal(await evaluate('document.getElementById("admin-password").type'), 'password');
  await evaluate('localStorage.setItem("fitpod_token", "customer-storage-fixture")');

  for (const [status, message] of [[401, 'Invalid email or password.'], [503, 'temporarily unavailable'], [429, 'Too many sign-in attempts']]) {
    loginStatus = status;
    await submit();
    await waitForText(message);
  }
  assert.equal(await evaluate('document.querySelector("button[type=submit]").disabled'), true);
  await waitFor(() => evaluate('!document.querySelector("button[type=submit]").disabled'), 'Retry-After did not release the form');

  await navigate('/admin/bookings?focus=calendar');
  await waitForText('Sign In to Admin Portal');
  loginStatus = 200;
  holdIdentity = Promise.withResolvers();
  await submit();
  await waitForText('Signing in…');
  await waitFor(() => calls.some(({ path }) => path === '/api/admin/auth/me'), 'Login did not verify identity');
  assert.equal(await evaluate('location.pathname'), '/admin/login');
  assert.equal(await evaluate('document.body.innerText.includes("Booking Management")'), false);
  holdIdentity.resolve();
  holdIdentity = null;
  await waitForText('Booking Management');
  assert.equal(await evaluate('location.pathname + location.search'), '/admin/bookings?focus=calendar');
  await assertWidths();
  await waitForText(user.name);
  assert.ok(calls.filter(({ path }) => path === '/api/admin/auth/login').every(call =>
    !call.authorization && call.method === 'POST' && JSON.parse(call.body).password === password));
  assert.ok(calls.filter(({ path }) => path === '/api/admin/auth/me').every(call => call.authorization === 'Bearer ' + token));
  assert.deepEqual(await evaluate('[Object.values(localStorage), Object.values(sessionStorage)]'), [['customer-storage-fixture'], []]);

  await clickText('Logout');
  await waitForText('Server sign-out could not be confirmed');
  assert.equal(await evaluate('document.body.innerText.includes("Booking Management")'), false);
  logoutStatus = 200;
  await clickText('Retry server sign-out');
  await waitForText('Sign In to Admin Portal');
  const logouts = calls.filter(({ path }) => path === '/api/admin/auth/logout');
  assert.equal(logouts.length, 2);
  assert.ok(logouts.every(call => call.body === '' && call.authorization === 'Bearer ' + token));

  await submit();
  await waitForText('Booking Management');
  await evaluate('(() => { const now = Date.now; Date.now = () => now() + 901000; window.dispatchEvent(new Event("focus")); Date.now = now; })()');
  await waitForText('Sign In to Admin Portal');
  await submit();
  await waitForText('Booking Management');
  await reload();
  await waitForText('Sign In to Admin Portal');
  assert.deepEqual(await evaluate('[Object.values(localStorage), Object.values(sessionStorage)]'), [['customer-storage-fixture'], []]);

  const output = JSON.stringify(diagnostics);
  for (const privateValue of [token, password, 'customer-storage-fixture']) assert.ok(!output.includes(privateValue));
  assert.ok(calls.filter(({ path }) => path.startsWith('/api/admin/bookings')).every(call => call.authorization === 'Bearer ' + token));
  console.log('Mocked Chrome verification passed at ' + widths.join(', ') + 'px for login and protected Booking views.');
  }
} finally {
  reportingFixture?.releaseSummary();
  reportingFixture?.releaseLate();
  holdIdentity?.resolve();
  holdRefresh?.resolve();
  browserControl?.close();
  socket?.close();
  if (browser && browser.exitCode === null && !browser.signalCode) {
    const exited = once(browser, 'exit', { signal: AbortSignal.timeout(5000) });
    browser.kill();
    await exited;
  }
  server?.httpServer?.closeAllConnections();
  await server?.close();
  for (const cleanup of fixtureCleanup) await cleanup();
  const resolved = await realpath(profile);
  assert.equal(dirname(resolved), temp);
  assert.ok(basename(resolved).startsWith('fitpod-admin-browser-'));
  await rm(resolved, { recursive: true, force: true, maxRetries: 8, retryDelay: 150 });
}
