import { bookingFixture, checkCustomerBookings } from './fixtures/customerBookings.mjs';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { writeFile, mkdtemp, readFile, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { createRequire } from 'node:module';
import { randomBytes } from 'node:crypto';
import { createServer } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { checkBookingBrowser, checkUnifiedBookingBrowser, mountBookingBrowserFixture } from './fixtures/adminBookingBrowser.mjs';
import { checkAvailability, createAvailabilityFixture } from './fixtures/availabilityBrowser.mjs';
import { checkRulesNavigation, createRulesUiFixture } from './fixtures/bookingRulesBrowser.mjs';
import { checkPageSettingsRecovery, createPageSettingsFixture } from './fixtures/pageSettingsBrowser.mjs';
import { checkPortalLoginUi } from './fixtures/portalLoginBrowser.mjs';
import { checkPortalBranding, createPortalBrandingFixture } from './fixtures/portalBrandingBrowser.mjs';
import { checkGymDashboard, gymDashboardFixture } from './fixtures/gymDashboardBrowser.mjs';

const binary = process.env.FITPOD_CHROME_BINARY;
if (!binary) throw new Error('Set FITPOD_CHROME_BINARY to a locally installed Chromium browser.');
const shared = process.env.FITPOD_ADMIN_BROWSER_MODE === 'browser-v1';
const persistent = shared || process.env.FITPOD_ADMIN_BROWSER_MODE === 'postgres';
const qualifyManagement = process.env.FITPOD_STAFF_BROWSER_MODE === 'management';
const qualifyStaff = qualifyManagement || process.env.FITPOD_STAFF_BROWSER_MODE === 'isolated';
const loginUiOnly = process.argv.includes('--login-ui-only');
const brandingOnly = process.argv.includes('--branding-only');
const profileOnly = process.argv.includes('--profile-only');
const gymDashboardOnly = process.argv.includes('--gym-dashboard-only');
const gymDashboardIntegrated = process.argv.includes('--gym-dashboard-integrated');
if (gymDashboardOnly && (persistent || qualifyStaff)) throw new Error('Gym Dashboard UI verification uses isolated mocked APIs.');
const gym = gymDashboardOnly || gymDashboardIntegrated ? gymDashboardFixture() : null;
const gymBackend = gymDashboardIntegrated ? new URL(process.env.FITPOD_GYM_FIXTURE_BASE) : null;
if (gymBackend && (gymBackend.hostname !== '127.0.0.1' || gymBackend.protocol !== 'http:' || !gymBackend.port
  || !process.env.FITPOD_GYM_FIXTURE_TOKEN || persistent || qualifyStaff)) throw new Error('Expected a disposable loopback Gym Dashboard API fixture.');
if (brandingOnly && (persistent || qualifyStaff)) throw new Error('Branding verification requires mocked portal sessions.');
const branding = brandingOnly || profileOnly ? createPortalBrandingFixture() : null;
if (loginUiOnly && (persistent || qualifyStaff)) throw new Error('Login UI verification requires mocked authentication.');
const qualifyFinancialMaintenance = process.env.FITPOD_VERIFY_FINANCIAL_MAINTENANCE === '1';
const qualifyCafeStorefront = process.env.FITPOD_VERIFY_CAFE_STOREFRONT === '1';
if (persistent && qualifyStaff) throw new Error('Run Staff and persistent Admin browser qualifications separately.');
if (qualifyFinancialMaintenance && (persistent || qualifyStaff)) throw new Error('Financial maintenance uses the mock API fixture.');
if (qualifyCafeStorefront && (persistent || qualifyStaff || qualifyFinancialMaintenance)) throw new Error('Run the Café storefront qualification separately with the mock API.');
const localHost = persistent || qualifyStaff ? 'localhost' : '127.0.0.1';
const verifyReporting = shared && process.env.FITPOD_VERIFY_BOOKING_UI === '1';
const verifyBookingRedesign = process.env.FITPOD_VERIFY_BOOKING_REDESIGN === '1';
const verifyUnifiedBooking = process.env.FITPOD_VERIFY_UNIFIED_BOOKING === '1';
const rulesUiFixture = process.env.FITPOD_VERIFY_RULES_WORKSPACE === '1'
  ? createRulesUiFixture(createRequire(new URL('../../backend/package.json', import.meta.url)), process.env.FITPOD_VERIFY_SCOPED_RULES === '1') : null;
const availabilityFixture = process.env.FITPOD_VERIFY_AVAILABILITY_UI === '1' ? createAvailabilityFixture() : null;
const pageSettingsFixture = process.env.FITPOD_VERIFY_PAGE_SETTINGS === '1' ? createPageSettingsFixture() : null;
if (pageSettingsFixture && (persistent || qualifyStaff)) throw new Error('Page Settings runs with isolated API fixtures.');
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
let holdLogin;
const menuCategory = { id: 'smoothies', name: 'Smoothies', isActive: true };
const menuItems = [
  { id: 'smoothie', categoryId: menuCategory.id, name: 'Fixture smoothie', sellingPrice: 650, description: 'Fruit blend', isAvailable: true },
  { id: 'iced-tea', categoryId: menuCategory.id, name: 'Fixture iced tea', sellingPrice: 500, isAvailable: false },
];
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
let bookingRulesCheck;
const fixtureCleanup = [];
let staffFixture;
let staffMiddleware;
let verificationError;
let verificationStage = 'starting browser and fixtures';

async function waitFor(check, message) {
  for (let count = 0; count < 240; count++) {
    const result = await check();
    if (result) return result;
    await delay(75);
  }
  throw new Error(message);
}

let walletMaintenance = false;

async function mockApi(req, res, next) {
  if (!req.url.startsWith('/api/')) return next();
  const path = req.url.split('?', 1)[0];
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  calls.push({ path, method: req.method, authorization: req.headers.authorization, body: Buffer.concat(chunks).toString() });
  if (branding?.respond(path, res)) return;
  let status = 404;
  let data;
  if (walletMaintenance && (path === '/api/wallet' || path.startsWith('/api/wallet/'))) {
    res.writeHead(503, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ success: false, code: 'FINANCIAL_MAINTENANCE' }));
  }
  if (path.startsWith('/api/bookings/') || path.startsWith('/api/group-bookings/')) {
    return bookingFixture(req, res, path);
  }
  const url = new URL(req.url, 'http://fixture');
  const authorized = req.headers.authorization === 'Bearer ' + token;
  if (gymBackend && authorized && ['/api/admin/bookings/dashboard', '/api/admin/bookings/dashboard/recent'].includes(path)) {
    const response = await fetch(new URL(path + url.search, gymBackend), {
      headers: { Authorization: 'Bearer ' + process.env.FITPOD_GYM_FIXTURE_TOKEN },
      redirect: 'error',
    });
    res.writeHead(response.status, { 'Content-Type': 'application/json' });
    return res.end(await response.text());
  }
  if (gym?.respond(url, res, authorized)) return;
  if (process.argv.includes('--profile-only') || loginUiOnly || brandingOnly) {
    if (path === '/api/admin/administrator-accounts/self/password-capability' && authorized) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ success: true, data: { enabled: true } }));
    }
    if (path === '/api/admin/administrator-accounts/self/password' && authorized) {
      profilePasswordChanged = true;
      return res.writeHead(204).end();
    }
    if (path.startsWith('/api/staff/auth/')) {
      const action = path.split('/').at(-1);
      if (action === 'login') {
        if (loginUiOnly && holdLogin) await holdLogin.promise;
        if (loginUiOnly && loginStatus !== 200) {
          res.writeHead(loginStatus, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({ message: 'The email or password is incorrect.' }));
        }
        staffProfileSignedIn = true;
      }
      if (staffProfileSignedIn && ['password', 'logout'].includes(action)) {
        staffProfileSignedIn = false;
        return res.writeHead(204).end();
      }
      res.writeHead(staffProfileSignedIn ? 200 : 401, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ data: staffProfileSignedIn ? {
        ...user, role: undefined, accountStatus: 'ACTIVE', permissions: [],
        roles: [{ code: staffProfileRole, name: staffProfileRole, active: true }],
        expiresAt: new Date(Date.now() + 900000).toISOString(), serverNow: new Date().toISOString(),
      } : null }));
    }
    if (path === '/api/admin/auth/me' && profilePasswordChanged) return res.writeHead(401).end();
  }
  if (pageSettingsFixture?.respond(path, req, res, Buffer.concat(chunks), authorized)) return;
  const fixtureResponse = rulesUiFixture?.response(url, req.method, Buffer.concat(chunks).toString(), authorized)
    ?? await availabilityFixture?.response(url, authorized);
  if (fixtureResponse) {
    [status, data] = fixtureResponse;
  } else if (path === '/api/admin/auth/login') {
    if (loginUiOnly && holdLogin) await holdLogin.promise;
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
  } else if (path === '/api/admin/bookings/summary' && req.headers.authorization === 'Bearer ' + token) {
    status = 200;
    data = { totalBookings: 4, upcomingBookings: 2, completedBookings: 1, pendingBookings: 1, cancelledBookings: 0, expiredBookings: 0 };
  } else if (path === '/api/cafe/menu') {
    status = 200;
    data = { categories: [menuCategory], items: menuItems };
  } else if (req.headers.authorization === 'Bearer ' + token && path === '/api/cafe/admin/categories') {
    status = 200;
    data = [menuCategory];
  } else if (req.headers.authorization === 'Bearer ' + token && path === '/api/cafe/admin/items') {
    status = 200;
    data = menuItems;
  } else if (path === '/api/auth/login' && req.method === 'POST') {
    status = 200;
    data = { token: 'customer-wallet-fixture', user: { name: 'Fixture Customer', userType: 'CUSTOMER' } };
  } else if (path === '/api/wallet' && req.headers.authorization === 'Bearer customer-wallet-fixture') {
    status = 200;
    data = { balance: 3500 };
  } else if (path === '/api/wallet/transactions' && req.headers.authorization === 'Bearer customer-wallet-fixture') {
    status = 200;
    data = { transactions: [] };
  }
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({ success: status === 200, data: status === 200 ? data : null }));
}

let profilePasswordChanged = false;
let staffProfileSignedIn = false;
let staffProfileRole;
browserQualification: try {
  let postgresMiddleware;
  let bookingMiddleware;
  if (verifyBookingRedesign || verifyUnifiedBooking) {
    const fromBackend = createRequire(new URL('../../backend/package.json', import.meta.url));
    bookingMiddleware = fromBackend('express')();
    reportingFixture = mountBookingBrowserFixture(bookingMiddleware, fromBackend, (req, res, next) => {
      if (req.headers.authorization === 'Bearer ' + token) return next();
      return res.status(401).json({ success: false });
    });
  }
  // This fixture owns all API traffic. The project's opt-in dev proxy can
  // forward unmounted fixture routes to the normal local application.
  server = await createServer({ configFile: false, envDir: false, cacheDir: join(profile, 'vite-cache'), define: { 'import.meta.env.VITE_API_URL': '"/api"',
    'import.meta.env.VITE_ADMIN_PERSISTENT_SESSION_PROTOCOL': JSON.stringify(shared ? 'browser-v1' : 'tab-v1'),
    'import.meta.env.VITE_ADMIN_PERSISTENT_SESSIONS_ENABLED': JSON.stringify(String(persistent)) },
  plugins: [react(), tailwindcss(), { name: 'staff-browser-fixture', configureServer(vite) {
      vite.middlewares.use((req, res, next) =>
      bookingMiddleware && /^\/api\/(?:admin\/bookings|pods)(?:[/?]|$)/.test(req.url) ? bookingMiddleware(req, res, next)
      : staffMiddleware && (req.url.startsWith('/api/staff/') ||
        (qualifyManagement && req.url.startsWith('/api/admin/')) ||
        (req.url === '/api/cafe/menu' && req.headers['x-fitpod-check-fixture-catalogue'] === '1'))
        ? staffMiddleware(req, res, next)
        : persistent ? (postgresMiddleware?.(req, res, next) ?? undefined) : mockApi(req, res, next));
  } }], server: { host: localHost, port: 0, hmr: false } });
  await server.listen();
  const origin = 'http://' + localHost + ':' + server.httpServer.address().port;
  if (qualifyStaff) {
    const fromBackend = createRequire(new URL('../../backend/package.json', import.meta.url));
    const { pgBin } = fromBackend('./tests/fixtures/staffSessionPostgres.js');
    if (!pgBin) throw new Error('Set FITPOD_STAFF_SESSION_PG_BIN for the disposable Staff database.');
    const { startOperationalStaffFixture } = fromBackend('./tests/fixtures/operationalStaffFixture.js');
    staffFixture = await startOperationalStaffFixture({ after: teardown => fixtureCleanup.push(teardown) }, { management: qualifyManagement });
    const { createOperationalStaffRouter } = fromBackend('./src/modules/staff/routes/operationalStaffRoutes.js');
    const { listPublicMenu } = fromBackend('./src/modules/cafe/repositories/cafePublicMenuRepository.js');
    const app = fromBackend('express')();
    if (qualifyManagement) {
      const { createStaffAuthorizationConfig } = fromBackend('./src/modules/staff/config/staffAuthorizationConfig.js');
      const { createStaffAuthRouter } = fromBackend('./src/modules/staff/routes/staffAuthRoutes.js');
      const { createStaffManagementRoutes } = fromBackend('./src/modules/staff/routes/staffManagementRoutes.js');
      app.locals.staffAuthorization = createStaffAuthorizationConfig(staffFixture.pool, { STAFF_JWT_SIGNING_KEY: randomBytes(32).toString('base64url') });
      const pass = (_req, _res, next) => next();
      app.use('/api', createStaffAuthRouter(pass, pass));
      const management = createStaffManagementRoutes({ pool: staffFixture.pool, origin });
      app.use('/api/admin', management.admin);
      app.use('/api/staff', createOperationalStaffRouter({ pool: staffFixture.pool, origin, setup: management.setup }));
    } else {
      app.use('/api/staff', createOperationalStaffRouter({ pool: staffFixture.pool, origin }));
    }
    app.get('/api/cafe/menu', async (_req, res) => res.json({ success: true, data: await listPublicMenu(staffFixture.pool) }));
    staffMiddleware = app;
  }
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
    const { createStaffAuthRouter } = fromBackend('./src/modules/staff/routes/staffAuthRoutes.js');
    const { createAdminPersistentSessions } = fromBackend('./src/modules/staff/config/adminPersistentSessions.js');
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
    if (shared && process.env.FITPOD_VERIFY_BOOKING_RULES_UI === '1') {
      const { mountRulesFixture } = await import('./fixtures/bookingRulesBrowser.mjs');
      bookingRulesCheck = await mountRulesFixture(app, fromBackend, fixtureCleanup);
    }
    app.use((_req, res) => res.status(404).json({ success: false }));
    postgresMiddleware = (req, res, next) => req.url.startsWith('/api/') ? app(req, res) : next();
  }
  browser = spawn(binary, ['--headless=new', '--disable-gpu', '--disable-background-networking', '--no-first-run',
    ...(pageSettingsFixture && process.env.FITPOD_PAGE_SETTINGS_ISOLATED_CHROME === '1'
      ? ['--no-sandbox', '--disable-features=RendererCodeIntegrity', '--disable-extensions'] : []),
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
      reject(new Error('Chromium did not answer ' + method + ' during ' + verificationStage));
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
  if (loginUiOnly) {
    verificationStage = 'checking mocked portal login UI';
    staffProfileRole = 'CAFE_STAFF';
    await checkPortalLoginUi({ send, evaluate, navigate, waitFor, calls, temp,
      pauseLogin(status) {
        loginStatus = status;
        holdLogin = Promise.withResolvers();
        return () => { holdLogin.resolve(); holdLogin = null; };
      },
    });
    break browserQualification;
  }
  if (qualifyFinancialMaintenance) {
    await navigate('/login');
    await waitFor(() => evaluate('Boolean(document.getElementById("login-password"))'), 'Customer login unavailable');
    await evaluate(`(() => {
      const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
      for (const [id, value] of [['login-email', 'customer@example.invalid'], ['login-password', 'customer fixture']]) {
        const input = document.getElementById(id);
        setValue.call(input, value);
        input.dispatchEvent(new Event('input', { bubbles: true }));
      }
      document.querySelector('form').requestSubmit();
    })()`);
    await waitForText('3,500');

    walletMaintenance = true;
    await navigate('/customer/home');
    await waitForText('Wallet balance unavailable.');
    await navigate('/wallet?payment=return&order_id=WT-FIXTURE');
    await waitForText('Wallet and payment operations are temporarily unavailable.');
    await waitForText('Payment status is temporarily unavailable.');
    await waitForText('Transaction history unavailable.');
    assert.equal(await evaluate('document.body.innerText.includes("Continue to review")'), false);
    assert.equal(await evaluate('document.body.innerText.includes("Wallet topped up")'), false);
    assert.equal(await evaluate('new URLSearchParams(location.search).get("order_id")'), 'WT-FIXTURE');
    await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
    await waitForText('Balance unavailable');
    assert.equal(await evaluate('document.querySelector(".phone-add")'), null);
    console.log('Customer dashboard and desktop/mobile wallet maintenance verified with the mock API.');
    break browserQualification;
  }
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
  async function checkCafeStorefront() {
    await navigate('/cafe');
    await waitForText('Fixture smoothie');
    assert.equal(await evaluate('location.pathname'), '/cafe-order');
    assert.ok(calls.some(call => call.path === '/api/cafe/menu' && !call.authorization));
    assert.equal(await evaluate('Boolean(document.querySelector(\'[aria-label="Increase quantity of Fixture iced tea"]\'))'), false);
    await evaluate('document.querySelector(\'article[aria-label="Fixture smoothie"] button\').click()');
    await waitFor(() => evaluate('Boolean(document.querySelector(\'[role="dialog"][aria-modal="true"]\'))'), 'Café item details did not open');
    await assertWidths();
    await evaluate('document.querySelector(\'[role="dialog"] button[aria-label^="Add 1 to cart"]\').click()');
    await waitFor(() => evaluate('Boolean(document.querySelector(\'[aria-label="Cart, 1 item"]\'))'), 'Café cart count did not update');
    await evaluate('document.querySelector(\'[aria-label="Cart, 1 item"]\').click()');
    await waitForText('Fixture smoothie');
    assert.equal(await evaluate('location.pathname'), '/cafe-order/cart');
    await evaluate('document.querySelector(\'[aria-label="Decrease quantity of Fixture smoothie"]\').click()');
    await waitForText('Your cart is empty');
  }
  if (qualifyCafeStorefront) {
    verificationStage = 'checking the Café storefront';
    await checkCafeStorefront();
    console.log('Café storefront redirect, public menu, item dialog and cart verified with the mock API.');
    break browserQualification;
  }
  function submit(inspect = evaluate, email = user.email, credential = password) {
    const fields = JSON.stringify({ 'admin-email': email, 'admin-password': credential });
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
  if (brandingOnly) {
    verificationStage = 'checking published portal branding';
    user.role = 'SUPER_ADMIN';
    user.permissions = ['portal.access', 'portal.full_access', 'admin_membership.manage', 'security.manage']
      .map(grant => 'admin.' + grant);
    staffProfileRole = 'CAFE_STAFF';
    await checkPortalBranding({ send, evaluate, navigate, waitFor, calls, temp, branding, submitAdmin: submit });
    break browserQualification;
  }
  if (gymDashboardOnly || gymDashboardIntegrated) {
    verificationStage = 'checking the Gym Dashboard';
    const restricted = process.argv.includes('--system-admin');
    const limited = process.argv.includes('--limited-system-admin');
    user.role = restricted || limited ? 'SYSTEM_ADMIN' : 'SUPER_ADMIN';
    user.permissions = ['portal.access', 'portal.full_access', 'bookings.read', 'pods.read',
      ...(restricted ? [] : ['payments.read', 'bookings.export', 'pods.update', 'pods.maintenance']),
    ].map(grant => 'admin.' + grant);
    if (limited) {
      const catalogue = await readFile(new URL('../../backend/database/catalogues/admin-rbac.phase-02.json', import.meta.url), 'utf8');
      user.permissions = JSON.parse(catalogue).SYSTEM_ADMIN;
    }
    await navigate('/admin/login');
    await waitFor(() => evaluate('Boolean(document.getElementById("admin-password"))'), 'Admin Login unavailable');
    await submit();
    await checkGymDashboard({ send, evaluate, waitFor, temp, calls, restricted, limited, gym, integrated: gymDashboardIntegrated });
    assert.equal(diagnostics.filter(entry => entry.exceptionDetails).length, 0, 'Unhandled browser exception');
    break browserQualification;
  }
  const clickText = text => evaluate('Array.from(document.querySelectorAll("button")).find(button => button.textContent.trim() === '
    + JSON.stringify(text) + ')?.click()');
  if (profileOnly) {
    loginStatus = logoutStatus = 200;
    const layoutEvidence = await mkdtemp(join(temp, 'fitpod-portal-layout-review-'));
    const screenshot = async (portal, state) => {
      const { data } = await send('Page.captureScreenshot', { format: 'png' });
      await writeFile(join(layoutEvidence, portal + '-' + state + '.png'), Buffer.from(data, 'base64'));
    };
    const trigger = 'button[aria-label$="profile menu"]';
    const panel = '[aria-label$="account menu"]';
    const open = async () => {
      await evaluate(`if (!document.querySelector('${panel}')) document.querySelector('${trigger}').click()`);
      await waitFor(() => evaluate(`Boolean(document.querySelector('${panel}'))`), 'Profile dropdown did not open');
    };
    const key = async value => {
      for (const type of ['keyDown', 'keyUp']) await send('Input.dispatchKeyEvent', { type, key: value, code: value,
        windowsVirtualKeyCode: { Escape: 27, Tab: 9, Enter: 13, ' ': 32 }[value],
        ...(value === ' ' ? { code: 'Space', ...(type === 'keyDown' ? { text: ' ' } : {}) } : {}) });
    };
    const staffLogin = async () => {
      await waitFor(() => evaluate('Boolean(document.querySelector("#staff-password"))'), 'Staff login missing');
      await evaluate(`(() => {
        const form = document.querySelector('main form');
        form.elements.email.value = 'staff@example.invalid';
        form.elements.password.value = 'fixture login password';
        form.requestSubmit();
      })()`);
    };
    let roleCases = 0;
    let viewportCases = 0;
    let passwordCases = 0;
    for (const role of ['SUPER_ADMIN', 'SYSTEM_ADMIN', 'CAFE_OPERATOR', 'INVENTORY_OPERATOR', 'CAFE_STAFF']) {
      verificationStage = 'profile role ' + role;
      const portal = role.endsWith('ADMIN') ? 'admin' : 'staff';
      const canChange = role !== 'SYSTEM_ADMIN';
      const roleLabel = {
        SUPER_ADMIN: 'Super Admin', SYSTEM_ADMIN: 'System Admin', CAFE_OPERATOR: 'Café Operator',
        INVENTORY_OPERATOR: 'Inventory Operator', CAFE_STAFF: 'Café Staff',
      }[role];
      user.role = role;
      user.name = role === 'SUPER_ADMIN' || role === 'CAFE_OPERATOR'
        ? 'Fixture Operator With An Intentionally Long Display Name' : 'Fixture ' + roleLabel;
      user.permissions = role === 'SUPER_ADMIN'
        ? ['portal.access', 'portal.full_access', 'admin_membership.manage', 'security.manage'].map(grant => 'admin.' + grant)
        : ['admin.portal.access'];
      staffProfileRole = role;
      await navigate('/' + portal + '/profile');
      if (portal === 'admin') {
        await waitForText('Admin Login');
        assert.equal(await evaluate('document.title'), 'Admin Login | FitPod');
        await submit();
      } else {
        await waitForText('Staff Login');
        assert.equal(await evaluate('document.title'), 'Staff Login | FitPod');
        await staffLogin();
      }
      await waitForText('Account Security');
      assert.equal(await evaluate(`document.querySelectorAll('aside a[href="/${portal}/profile"], dialog nav a[href="/${portal}/profile"]').length`), 0);
      for (const width of [320, 390, 768, 1440]) {
        await send('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: false });
        assert.ok(await evaluate(`(() => {
          const profile = document.querySelector('.portal-profile');
          const header = document.querySelector('button[aria-label$="profile menu"]').closest('header');
          const cards = [...profile.querySelectorAll('section')].map(card => card.getBoundingClientRect());
          return header.getBoundingClientRect().height === 68
            && parseInt(getComputedStyle(profile.closest('main')).paddingLeft) === ${width >= 768 ? 24 : 12}
            && /[0-9]{2}:[0-9]{2}:[0-9]{2}/.test(header.querySelector('time')?.textContent)
            && Math.abs(cards[0].width - cards[1].width) < 1
            && (${width} !== 1440 || cards[0].top === cards[1].top);
        })()`), role + ' profile density at ' + width);
        for (const theme of ['light', 'dark']) {
          await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: theme }] });
          await open();
          assert.ok(await evaluate(`(() => {
            const box = document.querySelector('${panel}');
            const rect = box.getBoundingClientRect();
            return rect.left >= 0 && rect.right <= innerWidth && document.documentElement.scrollWidth <= innerWidth
              && box.innerText.includes(${JSON.stringify(roleLabel)}) && box.innerText.includes('Active')
              && box.querySelectorAll('a,button').length === 1 && box.querySelector('a').textContent.trim() === 'My Profile'
              && Math.round(rect.width) === Math.min(${portal === 'admin' ? 280 : 300}, innerWidth - 24)
              && Math.round(box.querySelector('a').getBoundingClientRect().height) === ${portal === 'admin' ? 40 : 48}
              && getComputedStyle(box).backgroundColor === '${theme === 'light' ? 'rgb(255, 255, 255)' : 'rgb(23, 23, 23)'}';
          })()`), role + ' ' + width + ' ' + theme);
          await evaluate('document.querySelector("main").dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }))');
          assert.equal(await evaluate(`Boolean(document.querySelector('${panel}'))`), false);
          viewportCases++;
        }
      }
      const sidebarRoot = '#' + portal + '-desktop-sidebar';
      const navLabel = portal === 'admin' ? 'admin' : 'Staff';
      const shotRole = role === 'SUPER_ADMIN' || role === 'CAFE_OPERATOR';
      if (await evaluate(`Boolean(document.querySelector('[aria-label="Expand ${navLabel} sidebar"]'))`)) {
        await evaluate(`document.querySelector('[aria-label="Expand ${navLabel} sidebar"]').click()`);
      }
      await waitFor(() => evaluate(`document.querySelector('${sidebarRoot}').offsetWidth === 248`), 'Expanded sidebar width');
      assert.equal(await evaluate(`document.querySelector('${sidebarRoot} .portal-sidebar-name').textContent`), user.name);
      if (portal === 'staff') assert.equal(await evaluate('Boolean(document.querySelector("button[aria-label=Notifications]"))'), false);
      if (shotRole) {
        await waitFor(() => evaluate(`document.querySelector('${sidebarRoot} .portal-brand img')?.naturalWidth === 80`), 'CMS logo loaded');
        const clock = await evaluate('document.querySelector(".portal-header-clock").dateTime');
        await waitFor(() => evaluate(`document.querySelector(".portal-header-clock").dateTime !== ${JSON.stringify(clock)}`), 'Live clock did not advance');
        assert.ok(await evaluate(`(() => {
          const name = document.querySelector('${sidebarRoot} .portal-sidebar-name');
          const logo = document.querySelector('${sidebarRoot} .portal-brand-logo');
          return name.scrollWidth > name.clientWidth && name.tabIndex === 0
            && getComputedStyle(name).textOverflow === 'ellipsis' && logo.offsetWidth === 48 && logo.offsetHeight === 48
            && getComputedStyle(logo).borderRadius === '50%' && getComputedStyle(logo.querySelector('img')).objectFit === 'cover';
        })()`));
        await screenshot(portal, 'desktop');
        await evaluate(`document.querySelector('[aria-label="Collapse ${navLabel} sidebar"]').click()`);
        await waitFor(() => evaluate(`document.querySelector('${sidebarRoot}').offsetWidth === 72`), 'Collapsed sidebar width');
        await screenshot(portal, 'collapsed');
        await evaluate(`document.querySelector('[aria-label="Expand ${navLabel} sidebar"]').click()`);
        await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 800, deviceScaleFactor: 1, mobile: false });
        await evaluate(`document.querySelector('[aria-label="Open ${navLabel} navigation"]').click()`);
        await waitFor(() => evaluate('Boolean(document.querySelector("dialog[open] .portal-sidebar-name"))'), 'Mobile sidebar missing');
        assert.equal(await evaluate('document.querySelector("dialog[open] .portal-sidebar-name").textContent'), user.name);
        await screenshot(portal, 'mobile');
        await evaluate(`document.querySelector('[aria-label="Close ${navLabel} navigation"]').click()`);
        await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
      }
      await evaluate(`document.querySelector('${trigger}').focus()`);
      await key('Enter');
      await waitFor(() => evaluate('document.activeElement.textContent.trim() === "My Profile"'), 'Keyboard opening did not focus My Profile');
      await key('Escape');
      assert.equal(await evaluate(`document.activeElement === document.querySelector('${trigger}')`), true);
      await evaluate(`document.querySelector('aside a[href="/${portal}/dashboard"]').click()`);
      assert.equal(await evaluate('location.pathname'), '/' + portal + '/dashboard');
      await open();
      await evaluate(`document.querySelector('${panel} a').click()`);
      await waitFor(() => evaluate(`location.pathname === '/${portal}/profile' && Boolean(document.querySelector('main button[aria-haspopup=dialog]'))`),
        role + ' profile navigation did not finish');
      assert.equal(await evaluate('document.querySelector("main button[aria-haspopup=dialog]").disabled'), !canChange);
      if (canChange) {
        await send('Emulation.setDeviceMetricsOverride', { width: 320, height: 700, deviceScaleFactor: 1, mobile: false });
        await evaluate('document.querySelector("main button[aria-haspopup=dialog]").click()');
        await waitFor(() => evaluate('Boolean(document.querySelector("dialog[open] [name=currentPassword]"))'), 'Password form missing');
        assert.ok(await evaluate(`(() => {
          const rect = document.querySelector('dialog[open]').getBoundingClientRect();
          return rect.left >= 0 && rect.right <= innerWidth && rect.top >= 0 && rect.bottom <= innerHeight;
        })()`), 'Password dialog overflows the mobile viewport');
        await key('Escape');
        assert.equal(await evaluate('Boolean(document.querySelector("dialog[open]"))'), false);
        await evaluate('document.querySelector("main button[aria-haspopup=dialog]").click()');
        await waitFor(() => evaluate('Boolean(document.querySelector("dialog[open] [name=currentPassword]"))'), 'Profile modal missing');
        for (const name of ['currentPassword', 'newPassword', 'confirmation']) {
          const field = `document.querySelector('dialog[open] [name="${name}"]')`;
          await evaluate(`document.querySelector('dialog[open] [aria-controls="' + ${field}.id + '"]').click()`);
          assert.equal(await evaluate(`${field}.type`), 'text');
          await evaluate(`document.querySelector('dialog[open] [aria-controls="' + ${field}.id + '"]').click()`);
          assert.equal(await evaluate(`${field}.type`), 'password');
        }
        const changePath = portal === 'admin' ? '/api/admin/administrator-accounts/self/password' : '/api/staff/auth/password';
        const requests = () => calls.filter(call => call.path === changePath).length;
        const before = requests();
        const fill = confirmation => evaluate(`(() => {
          const form = document.querySelector('dialog[open] form');
          Object.assign(form.elements.currentPassword, { value: 'Previous fixture password' });
          form.elements.newPassword.value = 'V3ry-Str0ng!Fixture-Phrase';
          form.elements.confirmation.value = ${JSON.stringify(confirmation)};
          form.requestSubmit();
          form.requestSubmit();
        })()`);
        await fill('mismatch');
        await waitFor(() => evaluate('Boolean(document.querySelector("dialog[open] [role=alert]"))'), 'Validation error missing');
        assert.equal(requests(), before);
        await fill('V3ry-Str0ng!Fixture-Phrase');
        await waitFor(() => evaluate('location.pathname.endsWith("/login")'), 'Password change did not require login');
        assert.equal(requests(), before + 1);
        await navigate('/' + portal + '/profile');
        await waitFor(() => evaluate('location.pathname.endsWith("/login")'), 'Revoked session reopened profile');
        profilePasswordChanged = false;
        if (portal === 'admin') await submit();
        else await staffLogin();
        await waitForText('Account Security');
        passwordCases++;
      }
      const mobileLogout = roleCases % 2 === 1;
      await send('Emulation.setDeviceMetricsOverride', { width: mobileLogout ? 390 : 1440, height: 700, deviceScaleFactor: 1, mobile: false });
      const portalLabel = portal === 'admin' ? 'admin' : 'Staff';
      const sidebar = '#' + portal + '-desktop-sidebar';
      if (mobileLogout) await evaluate(`document.querySelector('[aria-label="Open ${portalLabel} navigation"]').click()`);
      else await evaluate(`document.querySelector('[aria-label="Collapse ${portalLabel} sidebar"]')?.click()`);
      const logout = `${mobileLogout ? 'dialog[open]' : sidebar} footer button`;
      assert.ok(await evaluate(`(() => {
        const button = document.querySelector('${logout}');
        if (!button) return false;
        const box = button.getBoundingClientRect();
        return box.height >= 44 && box.bottom <= innerHeight && button.textContent.trim() === 'Log Out';
      })()`), role + ' Logout is inaccessible');
      await evaluate(`document.querySelector('${logout}').focus()`);
      assert.equal(await evaluate(`document.activeElement === document.querySelector('${logout}')`), true);
      await key(' ');
      await waitFor(() => evaluate('location.pathname.endsWith("/login")'), role + ' Logout did not return to login');
      roleCases++;
    }
    console.log(`Profile browser verification passed: ${roleCases} roles, ${viewportCases} viewport/theme cases, ${passwordCases} successful mocked password changes. Layout screenshots: ${layoutEvidence}`);
    break browserQualification;
  }
  const sidebarLink = async (nav, path, action) => {
    const labels = [nav].flat();
    const query = labels.map(label => (label === 'Common Administration' ? '[role="group"]' : 'nav')
      + '[aria-label="' + label + '"] a[href="' + path + '"]').join(',');
    const locate = () => evaluate(`(() => {
      const link = [...document.querySelectorAll(${JSON.stringify(query)})].find(item => item.getClientRects().length);
      return link ? [true, link.${action}] : [false];
    })()`);
    let [found, result] = await locate();
    if (!found && labels.includes('Common Administration')) {
      await evaluate(`[...document.querySelectorAll('button[aria-expanded="false"]')]
        .find(button => button.getClientRects().length && button.textContent.trim() === 'Common Administration')?.click()`);
      [found, result] = await locate();
    }
    return found ? result : false;
  };
  const clickSidebar = path => sidebarLink(['Admin navigation', 'Common Administration'], path, 'click()');
  const switchWorkspace = path => sidebarLink('Business workspace', path, 'click()');
  const workspaceSelected = async path => (await sidebarLink('Business workspace', path, 'getAttribute("aria-current")')) === 'true';
  const toggleAdminSidebar = () => evaluate('document.querySelector("#admin-desktop-sidebar button[aria-expanded]").click()');
  const dashboardMetric = (section, label) => evaluate(`(() => {
    const labels = [...document.querySelectorAll(${JSON.stringify('section[aria-label="' + section + '"] p')})];
    return labels.find(item => item.textContent.trim() === ${JSON.stringify(label)})?.nextElementSibling?.textContent.trim();
  })()`);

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

  if (pageSettingsFixture) {
    verificationStage = 'checking Page Settings recovery';
    await checkPageSettingsRecovery({ evaluate, clickText, waitForText, waitFor, navigate, reload, submit, origin }, pageSettingsFixture);
    if (process.env.FITPOD_PAGE_SETTINGS_EVIDENCE) {
      for (const width of [390, 768, 1440]) {
        await send('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: false });
        assert.ok((await evaluate('document.documentElement.scrollWidth')) <= width);
        const { data } = await send('Page.captureScreenshot', { format: 'png' });
        await writeFile(join(process.env.FITPOD_PAGE_SETTINGS_EVIDENCE, `batch03-admin-${width}.png`), Buffer.from(data, 'base64'));
      }
    }
  } else if (rulesUiFixture) {
    verificationStage = 'checking Booking Settings workspace';
    await navigate('/admin/booking-rules');
    await waitForText('Admin Login');
    await submit();
    await checkRulesNavigation({ evaluate, clickText, waitForText, assertWidths, waitFor, send }, rulesUiFixture);
  } else if (verifyBookingRedesign || verifyUnifiedBooking) {
    verificationStage = 'checking Booking Management views';
    const screenshotDir = process.env.FITPOD_BOOKING_SCREENSHOTS;
    const capture = screenshotDir ? async name => {
      await send('Emulation.setDeviceMetricsOverride', { width: 1520, height: 1050, deviceScaleFactor: 1, mobile: false });
      await evaluate('window.scrollTo(0, 0)');
      await delay(250);
      const { data } = await send('Page.captureScreenshot', { format: 'png' });
      await writeFile(join(screenshotDir, name + '.png'), Buffer.from(data, 'base64'));
    } : undefined;
    await send('Browser.grantPermissions', { origin, permissions: ['clipboardReadWrite', 'clipboardSanitizedWrite'] });
    await send('Page.bringToFront');
    await navigate('/admin/bookings');
    await waitForText('Admin Login');
    await submit();
    const check = verifyUnifiedBooking ? checkUnifiedBookingBrowser : checkBookingBrowser;
    await check({ evaluate, clickText, waitForText, assertWidths, waitFor, capture, send }, reportingFixture);
  } else if (availabilityFixture) {
    verificationStage = 'checking Availability & Schedule';
    const screenshot = process.env.FITPOD_AVAILABILITY_SCREENSHOT;
    const capture = screenshot ? async () => {
      await send('Emulation.setDeviceMetricsOverride', { width: 1600, height: 1120, deviceScaleFactor: 1, mobile: false });
      const { data } = await send('Page.captureScreenshot', { format: 'png' });
      await writeFile(screenshot, Buffer.from(data, 'base64'));
    } : undefined;
    await checkAvailability({ navigate, waitForText, submit, clickText, evaluate, waitFor, assertWidths, capture }, availabilityFixture);
    console.log('Availability & Schedule browser verification passed.');
  } else if (qualifyManagement) {
    verificationStage = 'checking Admin management pages';
    await send('Emulation.setDeviceMetricsOverride',{width:1440,height:900,deviceScaleFactor:1,mobile:false});
    const form = (values, choices = [], inspect = evaluate, selector = 'dialog form') => inspect(`(() => {
      const form = document.querySelector(${JSON.stringify(selector)});
      for (const [name,value] of Object.entries(${JSON.stringify(values)})) form.elements[name].value = value;
      for (const choice of ${JSON.stringify(choices)}) [...form.querySelectorAll('label')].find(label =>
        label.textContent.includes(choice)).querySelector('input[type=checkbox]').click();
      form.requestSubmit();
    })()`);
    const grants = ['cafe.categories.read','cafe.menu.read','cafe.menu.set_availability','inventory.stock.read','cafe.orders.accept','cafe.orders.reject'];
    await navigate('/admin/roles');
    await waitForText('Admin Login');
    await submit(evaluate, staffFixture.emails.admin, staffFixture.password);
    await waitFor(() => evaluate('Boolean(document.querySelector("main button:not([disabled])"))'), 'Role list did not load');
    assert.equal(await evaluate('document.querySelector("#admin-desktop-sidebar .portal-brand-wordmark").textContent'), '.FitPod');
    await waitFor(() => evaluate(`Array.from(document.querySelectorAll("main button:not([disabled])"))
      .some(button => button.textContent.trim() === "Create custom role")`), 'Create custom role did not become available');
    await clickText('Create custom role');
    await waitFor(() => evaluate('Boolean(document.querySelector("dialog[open] [name=code]"))'), 'Role form did not open');
    await form({ code:'BROWSER_MIXED',name:'Browser mixed role' },grants);
    await waitForText('Edit role and grants');
    await clickText('Close');
    await waitFor(() => evaluate('!document.querySelector("dialog[open]")'), 'Role dialog did not close');

    await clickSidebar('/admin/staff');
    await waitFor(() => evaluate('location.pathname === "/admin/staff" && [...document.querySelectorAll("main button")].some(button => button.textContent === "Create Staff account" && !button.disabled)'), 'Staff page did not load');
    await clickText('Create Staff account');
    await waitFor(() => evaluate('Boolean(document.querySelector("dialog[open] [name=employeeCode]"))'), 'Staff create form did not open');
    const newEmail = 'browser-staff@staff-fixture.invalid';
    await form({ name:'Browser Staff account',email:newEmail,employeeCode:'BROWSER-STAFF-04' },['BROWSER_MIXED','INVENTORY_OPERATOR']);
    await waitForText('One-time Staff setup code');
    const code = await evaluate('document.querySelector("output[aria-label=\'Staff setup code\']").textContent');
    assert.equal(code.length,43);
    await clickText('Done');
    await waitForText('Effective operational permissions');
    assert.ok(await evaluate('document.querySelector("dialog").innerText.includes("Browser mixed role") && document.querySelector("dialog").innerText.includes("Inventory Operator")'));
    await clickText('Close');
    await waitFor(() => evaluate('!document.querySelector("dialog[open]")'), 'Staff dialog did not close');

    verificationStage = 'checking real Staff setup and sign-in';
    const credential = randomBytes(18).toString('base64url');
    const { targetId } = await send('Target.createTarget',{url:origin + '/staff/setup',background:true});
    const staffPage = await attachPage(targetId);
    const staffText = text => waitFor(() => staffPage('document.body?.innerText.includes(' + JSON.stringify(text) + ')'), 'Missing Staff browser UI: ' + text);
    await staffText('Set up your Staff password');
    assert.equal(await staffPage('document.querySelector("main .portal-login-wordmark").textContent'), '.FitPod');
    await form({code,password:credential,confirmation:credential},[],staffPage,'main form');
    await staffText('Your password is ready.');
    await staffPage('location.href = "/staff/cafe/menu"; true');
    await staffText('Staff Login');
    await form({email:newEmail,password:credential},[],staffPage,'main form');
    await staffText('Fixture smoothie');
    assert.ok(await staffPage('Boolean(document.querySelector("button[aria-label=\'Set Fixture smoothie Out of Stock\']"))'));
    await staffPage(`document.querySelector("button[aria-label='Set Fixture smoothie Out of Stock']").click()`);
    await staffText('Set In Stock');

    verificationStage = 'checking live grant removal and Admin drawer';
    await clickSidebar('/admin/roles');
    await waitFor(() => evaluate('location.pathname === "/admin/roles" && [...document.querySelectorAll("main button")].some(button => button.textContent === "Browser mixed role")'), 'Custom role was not visible after returning to the role list');
    await clickText('Browser mixed role');
    await waitForText('Edit role and grants');
    await clickText('Edit role and grants');
    await waitFor(() => evaluate('Boolean(document.querySelector("dialog[open] form"))'), 'Role edit form did not open');
    await form({ description: 'Metadata only' });
    await waitFor(() => evaluate('!document.querySelector("dialog[open] form") && document.querySelector("dialog")?.innerText.includes("Metadata only")'), 'Metadata update did not finish');
    await clickText('Edit role and grants');
    await waitFor(() => evaluate('Boolean(document.querySelector("dialog[open] form"))'), 'Role edit form did not reopen');
    assert.deepEqual(await evaluate(`[...document.querySelectorAll('dialog form label')].filter(label =>
      label.querySelector('input[type=checkbox]:checked')).map(label =>
      ${JSON.stringify(grants)}.find(code => label.textContent.includes(code))).sort()`), [...grants].sort());
    await form({},grants.slice(0,3));
    await waitFor(() => evaluate('!document.querySelector("dialog[open] form") && [...document.querySelectorAll("dialog button")].some(button => button.textContent === "Edit role and grants")'), 'Role update did not finish');
    await staffPage('location.reload(); true');
    await staffText('Staff access denied');
    await send('Target.closeTarget',{targetId});
    await clickText('Close');
    await assertWidths();
    await send('Emulation.setDeviceMetricsOverride',{width:390,height:460,deviceScaleFactor:1,mobile:false});
    await evaluate(`document.querySelector('button[aria-label="Open admin navigation"]').click()`);
    await waitFor(() => evaluate('Boolean(document.querySelector("#admin-drawer[open]"))'), 'Admin drawer did not open');
    assert.ok(await sidebarLink('Common Administration','/admin/staff','href'));
    assert.ok(await sidebarLink('Common Administration','/admin/roles','href'));
    console.log('Isolated Admin management Chrome verification passed for custom roles, onboarding, Staff sign-in, live grant removal and mobile navigation.');
  } else if (shared) {
    const history = 'JSON.parse(localStorage.getItem("fitpod.admin.browser-v1.enrollment"))?.sessionRef ?? null';
    const booking = 'document.body?.innerText.includes("Booking Management")';
    const pendingLogout = 'document.body?.innerText.includes("Server logout could not be confirmed")';
    const warning = 'Boolean(document.querySelector("dialog")?.open)';
    const count = operation => calls.filter(call => call.path === '/api/admin/auth/' + operation).length;
    const open = async () => {
      const target = await send('Target.createTarget', { url: origin + '/admin/bookings', background: true });
      return { target, inspect: await attachPage(target.targetId) };
    };
    await navigate('/admin/bookings');
    await waitForText('Admin Login');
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
    if (bookingRulesCheck) await bookingRulesCheck({ evaluate, clickText, waitForText, assertWidths, waitFor, send });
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
    await waitFor(() => inspectSeparate('document.body?.innerText.includes("Admin Login")'),
      'Isolated Chrome context inherited profile authentication');
    assert.equal(await inspectSeparate(history), null);
    await submit(inspectSeparate);
    await waitFor(() => inspectSeparate(booking), 'Different profile did not sign in independently');
    const separateRef = await inspectSeparate(history);
    assert.match(separateRef, /^[0-9a-f-]{36}$/);
    assert.notEqual(separateRef, ref);
    await send('Target.closeTarget', { targetId: simultaneous.target.targetId });
    assert.equal(await evaluate(booking), true);
    const reopened = await open();
    await waitFor(() => reopened.inspect(booking), 'Reopened tab did not restore after closing its predecessor');
    assert.equal(await reopened.inspect(history), ref);
    assert.equal(count('login'), 2);
    await send('Target.closeTarget', { targetId: reopened.target.targetId });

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
    assert.equal(await evaluate('document.activeElement.textContent'), 'Log Out');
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
    await other.inspect('Array.from(document.querySelectorAll("button")).find(button => button.textContent.trim() === "Log Out").click()');
    await waitForText('Server logout could not be confirmed');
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
    await waitForText('Server logout could not be confirmed');

    logoutStatus = 204;
    dropLogoutAcknowledgement = true;
    const beforeRetry = count('logout');
    await clickText('Retry server logout');
    await waitFor(() => count('logout') > beforeRetry, 'Lost-response simulation did not dispatch');
    await waitForText('Server logout could not be confirmed');
    assert.equal((await pg.query('SELECT revocation_reason FROM public.staff_sessions WHERE id=$1', [ref])).rows[0].revocation_reason, 'logout');
    await clickText('Retry server logout');
    await waitForText('Admin Login');
    for (const peer of [other, pendingPeer]) {
      await waitFor(() => peer.inspect('document.body?.innerText.includes("Admin Login")'), 'Peer remained protected after logout');
      await send('Target.closeTarget', { targetId: peer.target.targetId });
    }
    assert.equal(await evaluate(history), null);
    assert.equal(await inspectSeparate(booking), true);
    assert.equal((await pg.query('SELECT revoked_at FROM public.staff_sessions WHERE id=$1', [separateRef])).rows[0].revoked_at, null);
    await control('Target.disposeBrowserContext', { browserContextId });

    await submit();
    await waitForText('Booking Management');
    const loginsBeforeWorkspaceSwitch = count('login');
    await switchWorkspace('/admin/cafe/dashboard');
    await waitForText('Café Dashboard');
    await clickSidebar('/admin/audit-logs');
    await waitFor(() => evaluate('location.pathname === "/admin/audit-logs"'), 'Shared administration route did not open');
    await toggleAdminSidebar();
    await reload();
    await waitFor(() => workspaceSelected('/admin/cafe/dashboard'), 'Café workspace did not survive refresh on a shared route');
    assert.equal(await evaluate('sessionStorage.getItem("fitpod.admin.workspace")'), 'cafe');
    assert.equal(await evaluate('document.querySelector("#admin-desktop-sidebar").offsetWidth'), 72);
    assert.equal(await evaluate('document.querySelector("button[aria-label=\'Expand admin sidebar\']").getAttribute("aria-expanded")'), 'false');
    await toggleAdminSidebar();
    assert.equal(await evaluate('sessionStorage.getItem("fitpod.admin.sidebar-collapsed")'), null);
    assert.equal(count('login'), loginsBeforeWorkspaceSwitch);
    await switchWorkspace('/admin/dashboard');
    await waitForText('Gym Dashboard');
    await clickSidebar('/admin/bookings');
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
    await waitForText('Admin Login');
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
    await waitFor(() => inspectOther('location.pathname === "/admin/login" && document.body.innerText.includes("Admin Login")'), 'New tab inherited authentication');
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
    await waitFor(() => inspectPopup('location.pathname === "/admin/login" && document.body.innerText.includes("Admin Login")'),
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
    await clickText('Log Out');
    await waitForText('Server logout could not be confirmed');
    assert.equal(await evaluate('document.body.innerText.includes("Booking Management")'), false);
    const noRestoreRequests = () => calls.filter(call => call.selector === selector &&
      ['/api/admin/auth/refresh', '/api/admin/auth/session'].includes(call.path)).length;
    const restoreRequestsBefore = noRestoreRequests();
    await evaluate('history.replaceState({ ...history.state, fixture: true }, "")');
    await reload();
    await waitForText('Server logout could not be confirmed');
    assert.deepEqual(await evaluate('JSON.parse(sessionStorage.getItem("fitpod.admin.tab"))'), { selector, status: 'logout-pending' });
    const lockedHistory = await send('Page.getNavigationHistory');
    await navigate('/login');
    await waitFor(() => evaluate('location.pathname === "/login"'), 'Public route did not load');
    await send('Page.navigateToHistoryEntry', { entryId: lockedHistory.entries[lockedHistory.currentIndex].id });
    await waitForText('Server logout could not be confirmed');
    const afterBack = await send('Page.getNavigationHistory');
    const forward = afterBack.entries[afterBack.currentIndex + 1];
    assert.ok(forward);
    await send('Page.navigateToHistoryEntry', { entryId: forward.id });
    await waitFor(() => evaluate('location.pathname === "/login"'), 'Public forward route did not load');
    await navigate('/admin/users');
    await waitForText('Server logout could not be confirmed');
    assert.equal(await evaluate('location.pathname'), '/admin/users');
    assert.equal(noRestoreRequests(), restoreRequestsBefore);
    const beforeRetry = await pg.query('SELECT revoked_at FROM public.staff_sessions WHERE tab_selector=$1', [selector]);
    assert.equal(beforeRetry.rows[0].revoked_at, null);

    logoutStatus = 204;
    dropLogoutAcknowledgement = true;
    const logoutCount = () => calls.filter(call => call.path === '/api/admin/auth/logout' && call.selector === selector).length;
    const attemptsBefore = logoutCount();
    await clickText('Retry server logout');
    await waitFor(() => logoutCount() > attemptsBefore, 'Lost-response logout request did not start');
    await waitForText('Server logout could not be confirmed');
    const committed = await pg.query('SELECT revocation_reason FROM public.staff_sessions WHERE tab_selector=$1', [selector]);
    assert.equal(committed.rows[0].revocation_reason, 'logout');
    await reload();
    await waitForText('Server logout could not be confirmed');
    const retryAttempts = logoutCount();
    await clickText('Retry server logout');
    await waitFor(() => logoutCount() > retryAttempts, 'Confirmed retry did not reach the server');
    await waitForText('Admin Login');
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
    await waitForText('Admin Login');
    await submit();
    await waitForText('Booking Management');
    const abandoned = await evaluate('sessionStorage.getItem("fitpod.admin.tab")');
    assert.notEqual(abandoned, selector);
    logoutStatus = 503;
    await clickText('Log Out');
    await waitForText('Server logout could not be confirmed');
    await clickText('Sign out locally');
    await waitForText('Server logout is still unconfirmed.');
    await reload();
    await waitForText('Server logout is still unconfirmed.');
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
    await waitForText('Admin Login');
    await submit();
    await waitForText('Booking Management');
    await reload();
    await waitForText('Admin Login');
    assert.equal(await evaluate('document.body.innerText.includes("Booking Management")'), false);
    assert.ok(calls.filter(({ path }) => path.startsWith('/api/admin/bookings')).every(call => call.bearer && !call.cookie));
    assert.ok(!JSON.stringify(diagnostics).includes(password));
    console.log('Chrome + disposable PostgreSQL verification passed at ' + widths.join(', ') + 'px for login, Booking and session warning.');
  } else {
  if (staffFixture && process.argv.includes('--staff-only')) {
    await send('Emulation.setDeviceMetricsOverride',{width:1440,height:900,deviceScaleFactor:1,mobile:false});
    await checkStaff();
  } else {
  await navigate('/admin/users/nested');
  await waitForText('Admin Login');
  assert.equal(await evaluate('location.pathname'), '/admin/login');
  assert.equal(await evaluate('history.state.usr.returnTo'), '/admin/users/nested');
  await assertWidths();
  assert.equal(await evaluate('document.querySelector("label[for=admin-email]").textContent'), 'Email');
  await evaluate('document.querySelector("button[aria-pressed]").click()');
  assert.equal(await evaluate('document.getElementById("admin-password").type'), 'text');
  await evaluate('document.querySelector("button[aria-pressed]").click()');
  assert.equal(await evaluate('document.getElementById("admin-password").type'), 'password');
  await evaluate('localStorage.setItem("fitpod_token", "customer-storage-fixture")');

  for (const [status, message] of [[401, 'Invalid email or password.'], [503, 'temporarily unavailable'], [429, 'Too many login attempts']]) {
    loginStatus = status;
    await submit();
    await waitForText(message);
  }
  assert.equal(await evaluate('document.querySelector("button[type=submit]").disabled'), true);
  await waitFor(() => evaluate('!document.querySelector("button[type=submit]").disabled'), 'Retry-After did not release the form');

  await navigate('/admin/bookings?focus=calendar');
  await waitForText('Admin Login');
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

  await clickText('Log Out');
  await waitForText('Server logout could not be confirmed');
  assert.equal(await evaluate('document.body.innerText.includes("Booking Management")'), false);
  logoutStatus = 200;
  await clickText('Retry server logout');
  await waitForText('Admin Login');
  const logouts = calls.filter(({ path }) => path === '/api/admin/auth/logout');
  assert.equal(logouts.length, 2);
  assert.ok(logouts.every(call => call.body === '' && call.authorization === 'Bearer ' + token));

  await submit();
  await waitForText('Booking Management');
  await evaluate('(() => { const now = Date.now; Date.now = () => now() + 901000; window.dispatchEvent(new Event("focus")); Date.now = now; })()');
  await waitForText('Admin Login');
  await submit();
  await waitForText('Booking Management');
  await reload();
  await waitForText('Admin Login');
  assert.deepEqual(await evaluate('[Object.values(localStorage), Object.values(sessionStorage)]'), [['customer-storage-fixture'], []]);

  const output = JSON.stringify(diagnostics);
  for (const privateValue of [token, password, 'customer-storage-fixture']) assert.ok(!output.includes(privateValue));
  assert.ok(calls.filter(({ path }) => path.startsWith('/api/admin/bookings')).every(call => call.authorization === 'Bearer ' + token));
  verificationStage = 'checking Customer routes';
  await navigate('/about');
  await waitForText('A better experience');
  await navigate('/cafe');
  await waitForText('GOOD ENERGY.');
  assert.equal(await evaluate(`Boolean(document.querySelector('[aria-label^="Increase quantity"]'))`), false);
  await navigate('/cafe-order/cart');
  await waitForText('Sign in to access your customer portal');
  assert.match(await evaluate('location.search'), /next=%2Fcafe-order%2Fcart/);
  await navigate('/cafe');
  await waitForText('Order now');
  await evaluate(`document.querySelector('a[href^="/login?next="]').click()`);
  await waitForText('Sign in to access your customer portal');
  await evaluate(`(() => {
    const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    for (const [id, value] of [['login-email', 'customer@example.invalid'], ['login-password', 'customer fixture']]) {
      const input = document.getElementById(id);
      setValue.call(input, value);
      input.dispatchEvent(new Event('input', { bubbles: true }));
    }
    document.querySelector('form').requestSubmit();
  })()`);
  await waitForText('Café');
  await waitForText('Fixture smoothie');
  assert.ok(calls.some(call => call.path === '/api/cafe/menu' && !call.authorization));
  assert.equal(await evaluate('Boolean(document.querySelector(\'nav[aria-label="Customer"] a[aria-current="page"][href="/cafe-order"]\'))'), true);
  assert.equal(await evaluate('Boolean(document.querySelector(\'[aria-label="Increase quantity of Fixture iced tea"]\'))'), true);
  await evaluate('document.querySelector(\'article[aria-label="Fixture smoothie"] button\').click()');
  await waitFor(() => evaluate('Boolean(document.querySelector("dialog[open]"))'), 'Café item details did not open');
  await assertWidths();
  await evaluate('document.querySelector(\'dialog button[aria-label^="Add 1 to cart"]\').click()');
  await waitForText('Cart (1)');
  await evaluate('document.querySelector(\'a[href="/cafe-order/cart"]\').click()');
  await waitForText('Online checkout is currently unavailable');
  await waitForText('Fixture smoothie');
  await evaluate('document.querySelector(\'[aria-label="Decrease quantity of Fixture smoothie"]\').click()');
  await waitForText('Your cart is empty');

  await navigate('/login');
  await waitForText('Sign in to access your customer portal');
  await evaluate(`(() => {
    const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    for (const [id, value] of [['login-email', 'customer@example.invalid'], ['login-password', 'customer fixture']]) {
      const input = document.getElementById(id);
      setValue.call(input, value);
      input.dispatchEvent(new Event('input', { bubbles: true }));
    }
    document.querySelector('form').requestSubmit();
  })()`);
  await waitForText('Welcome back, Fixture');
  await waitForText('3,500');
  await assertWidths();
  await evaluate('document.querySelector("a[href=\\"/wallet\\"]").click()');
  await waitForText('Your wallet');
  await waitForText('3,500');
  await waitForText('Transaction history');
  await assertWidths();

  // Check the phone presentation itself in addition to document width.
  async function phoneCheck(view) {
    for (const width of [320, 360, 375, 390, 414, 430]) {
      await send('Emulation.setDeviceMetricsOverride', { width, height: 844, deviceScaleFactor: 1, mobile: true });
      await waitFor(() => evaluate('Boolean(document.querySelector(".phone-tabs"))'), 'Missing mobile navigation');
      assert.deepEqual(await evaluate('Array.from(document.querySelector(".phone-tabs").children, node => node.ariaLabel || node.textContent)'),
        ['Home', 'Bookings', 'Create booking', 'Cafe', 'Profile']);
      assert.equal(await evaluate('document.documentElement.scrollWidth'), width);
      assert.equal(await evaluate('document.querySelector(".phone-tabs").getBoundingClientRect().bottom'), 844);
      assert.equal(await evaluate('document.querySelector(".cp-bar") === null'), true);
      if (process.env.FITPOD_CUSTOMER_EVIDENCE && width === 390) {
        const { data } = await send('Page.captureScreenshot', { format: 'png' });
        await writeFile(join(process.env.FITPOD_CUSTOMER_EVIDENCE, view + '-fixture.png'), Buffer.from(data, 'base64'));
      }
    }
  }
  await phoneCheck('wallet');
  await evaluate('document.querySelector(".phone-add").click()');
  await waitForText('Continue to review');
  await evaluate('document.querySelector(".money-sheet section > button").click()');
  await waitForText('Confirm payment');
  await evaluate('document.querySelector("[aria-label=\\"Close review\\"]").click()');
  await waitFor(() => evaluate('Boolean(document.querySelector(".money-sheet[open]"))'), 'Missing amount sheet');
  await evaluate('document.querySelector(".money-sheet").close()');
  await evaluate('document.querySelector(".phone-tabs a").click()');
  await waitForText('Book Your Pod');
  await phoneCheck('home');
  await evaluate('document.querySelector(".phone-date").click()');
  await waitFor(() => evaluate('Boolean(document.querySelector(".phone-calendar"))'), 'Missing inline calendar');
  await evaluate('document.querySelector(".phone-calendar [aria-current]").click()');
  assert.equal(await evaluate('document.querySelector(".phone-calendar")'), null);
  await evaluate('document.querySelector(".phone-roller [aria-selected=true]").nextElementSibling.click()');
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  await waitForText('Quick booking');
  assert.equal(await evaluate('document.querySelector("select[aria-label=Minutes]").value'), '15');

  await checkCustomerBookings({ send, evaluate, waitFor, waitForText, navigate, calls });

  await checkStaff();
  await checkUnifiedAdmin();
  }

  async function checkStaff() {
  const staffNav = () => evaluate(`Array.from(document.querySelectorAll('nav[aria-label="Staff navigation"] a'), link => link.getAttribute('href'))`);
  async function staffLogin(path, name) {
    await navigate(path);
    await waitForText('Staff Login');
    await waitFor(() => evaluate('Boolean(document.getElementById("staff-password"))'), 'Staff login form unavailable');
    assert.equal(await evaluate('document.querySelector("main .portal-login-wordmark").textContent'), '.FitPod');
    assert.equal(await evaluate('Boolean(document.querySelector("#staff-preview-scenario"))'), false);
    assert.equal(await evaluate('document.querySelector("[name=password]").type'), 'password');
    await evaluate(`document.querySelector('[aria-label="Show password"]').click()`);
    assert.equal(await evaluate('document.querySelector("[name=password]").type'), 'text');
    await evaluate(`(() => {
      const form = document.querySelector('main form');
      form.elements.email.value = ${JSON.stringify(staffFixture.emails[name])};
      form.elements.password.value = ${JSON.stringify(staffFixture.password)};
      form.requestSubmit();
    })()`);
  }

  if (staffFixture) {
    verificationStage = 'checking Staff read-only access';
    await staffLogin('/staff/cafe/menu?source=direct#menu', 'reader');
    await waitForText('Fixture smoothie');
    assert.equal(await evaluate('location.pathname + location.search + location.hash'), '/staff/cafe/menu?source=direct#menu');
    assert.equal(await evaluate(`Boolean(document.querySelector('button[aria-label^="Set Fixture smoothie"]'))`), false);
    assert.equal((await staffNav()).some(path => path.startsWith('/staff/inventory/')), false);
    await navigate('/staff/inventory/stock');
    await waitForText('Staff access denied');
    await clickText('Log Out');
    await waitForText('Staff Login');
    await waitFor(() => evaluate('Boolean(document.getElementById("staff-password"))'), 'Staff sign-out did not finish');

    verificationStage = 'checking Staff combined grants and menu availability';
    await staffLogin('/cafe-portal/staff/walk-in?source=legacy#menu', 'combined');
    await waitForText('Staff access denied');
    await waitFor(() => evaluate('location.pathname === "/staff/cafe/pos"'), 'Staff canonical URL did not resolve');
    assert.equal(await evaluate('location.pathname + location.search + location.hash'), '/staff/cafe/pos?source=legacy#menu');
    assert.ok((await staffNav()).includes('/staff/inventory/stock'));
    await navigate('/staff/inventory/stock');
    await waitForText('Stock & movements');
    await waitForText('Stock levels are unavailable.');
    await clickText('Order deduction');
    await waitForText('No recipe available.');
    assert.equal(await evaluate('Array.from(document.querySelectorAll("main button")).find(button => button.textContent.includes("Deduct ingredients")).disabled'), true);
    await navigate('/staff/inventory/profit');
    await waitForText('Staff page unavailable');
    await navigate('/staff/cafe/menu');
    await waitForText('Fixture smoothie');
    await evaluate(`document.querySelector('button[aria-label="Set Fixture smoothie Out of Stock"]').click()`);
    await waitForText('Set In Stock');
    const publicResponse = await fetch(origin + '/api/cafe/menu', { headers: { 'X-FitPod-Check-Fixture-Catalogue': '1' } });
    assert.equal((await publicResponse.json()).data.items.length, 0);
    await reload();
    await waitForText('Set In Stock');
    assert.equal(await evaluate('document.querySelector("#staff-desktop-sidebar .portal-brand-wordmark").textContent'), '.FitPod');
    await evaluate(`document.querySelector('button[aria-label="Collapse Staff sidebar"]').click()`);
    assert.equal(await evaluate('document.getElementById("staff-desktop-sidebar").offsetWidth'), 72);
    assert.equal(await evaluate('document.querySelector("#staff-desktop-sidebar .portal-brand-logo img")?.alt ?? document.querySelector("#staff-desktop-sidebar .portal-brand-fallback")?.getAttribute("aria-label")'), '.FitPod');
    await evaluate(`document.querySelector('button[aria-label="Expand Staff sidebar"]').click()`);
    await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 460, deviceScaleFactor: 1, mobile: false });
    assert.equal(await evaluate('document.querySelector(".portal-header-clock").closest("header").querySelector("h1").textContent'), 'Staff Portal');
    await evaluate(`document.querySelector('button[aria-label="Open Staff navigation"]').click()`);
    await waitFor(() => evaluate('Boolean(document.querySelector("#staff-navigation-drawer[open]"))'), 'Staff drawer did not open');
    assert.equal(await evaluate('document.querySelector("#staff-navigation-drawer .portal-brand-wordmark").innerText'), '.FitPod');
    assert.equal(await evaluate(`Boolean(document.querySelector('#staff-navigation-drawer a[href="/staff/profile"]'))`), false);
    await evaluate(`document.querySelector('[aria-label="Close Staff navigation"]').click()`);
    await evaluate(`document.querySelector('button[aria-label$="profile menu"]').click()`);
    await evaluate(`document.querySelector('[aria-label="Staff account menu"] a[href="/staff/profile"]').click()`);
    await waitForText('FIXTURE-combined');
    assert.equal(await evaluate('Boolean(document.querySelector("#staff-navigation-drawer[open]"))'), false);
    await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });

    verificationStage = 'checking concurrent Staff tabs';
    const { targetId } = await send('Target.createTarget', { url: origin + '/staff/cafe/menu', background: true });
    const peer = await attachPage(targetId);
    const peerMenu = () => peer('document.body?.innerText.includes("Fixture smoothie")');
    await waitFor(peerMenu, 'Staff session did not restore in a new tab');
    await Promise.all([peer('location.reload(); true'), reload()]);
    await waitFor(peerMenu, 'Concurrent Staff tab reload did not restore');
    await waitForText('FIXTURE-combined');
    verificationStage = 'checking Staff warning, continuation and logout';
    await staffFixture.pool.query(`UPDATE public.staff_portal_sessions SET created_at=now()-interval '29 minutes',
      last_activity_at=now()-interval '29 minutes' WHERE user_id=$1 AND revoked_at IS NULL`, [staffFixture.ids.combined]);
    await reload();
    await waitForText('Continue Session');
    await clickText('Continue Session');
    await waitFor(() => evaluate('!document.body.innerText.includes("Continue Session")'), 'Staff continuation did not dismiss warning');
    await clickText('Log Out');
    await waitForText('Staff Login');
    await waitFor(() => peer('document.body?.innerText.includes("Staff Login")'), 'Staff logout did not propagate');
    await waitFor(() => evaluate('Boolean(document.getElementById("staff-password"))'), 'Staff sign-out did not finish');
    await send('Target.closeTarget', { targetId });
    await staffLogin('/staff/dashboard', 'empty');
    await waitForText('No operational access');
    assert.deepEqual(await staffNav(), ['/staff/dashboard']);
    await clickText('Log Out');
    await waitForText('Staff Login');
    console.log('Isolated Staff Chrome checks passed for login, permission scopes, availability, refresh, tabs, continuation, logout and responsive navigation.');
  } else {
    await navigate('/staff/inventory/stock');
    await waitForText('Staff Login');
    assert.equal(await evaluate('document.querySelector("main .portal-login-wordmark").textContent'), '.FitPod');
    assert.equal(await evaluate('Boolean(document.querySelector("#staff-preview-scenario"))'), false);
  }
  }

  async function checkUnifiedAdmin() {
  verificationStage = 'checking unified Admin routes and sidebar';
  await navigate('/admin/orders');
  await waitForText('Admin Login');
  assert.equal(await evaluate('history.state.usr.returnTo'), '/admin/orders');
  const cafeAdminCalls = () => calls.filter(call => call.path.startsWith('/api/cafe/admin/'));
  const loginCount = calls.filter(call => call.path === '/api/admin/auth/login').length;
  await navigate('/cafe-portal/admin/menu?source=legacy#menu');
  await waitForText('Admin Login');
  assert.equal(await evaluate('history.state.usr.returnTo'), '/admin/cafe/menu?source=legacy#menu');
  assert.equal(cafeAdminCalls().length, 0);
  await submit();
  await waitForText('Fixture smoothie');
  assert.equal(await evaluate('location.pathname + location.search + location.hash'), '/admin/cafe/menu?source=legacy#menu');
  await waitFor(() => evaluate('Boolean(document.querySelector(\'nav[aria-label="Admin navigation"]\'))'), 'Missing unified Admin sidebar');
  assert.ok(cafeAdminCalls().some(call => call.path === '/api/cafe/admin/items' && call.authorization === 'Bearer ' + token));
  await clickText('Add menu item');
  await waitFor(() => evaluate('Boolean(document.getElementById("item-form-title"))'), 'Missing menu form');
  await clickText('Cancel');
  await evaluate('document.querySelector(\'a[href="/admin/cafe/categories"]\').click()');
  await waitFor(() => evaluate('location.pathname === "/admin/cafe/categories" && Array.from(document.querySelectorAll("button")).some(button => button.textContent.trim() === "Add category" && !button.disabled)'), 'Café categories did not finish loading');
  await waitForText('Smoothies');
  await clickText('Add category');
  await waitFor(() => evaluate('Boolean(document.getElementById("category-form-title"))'), 'Missing category form');
  await clickText('Cancel');
  await evaluate('document.querySelector(\'a[href="/admin/orders"]\').click()');
  await waitForText('All Cafe Orders');
  await evaluate('document.querySelector(\'a[href="/admin/reports/cafe"]\').click()');
  await waitFor(() => evaluate('Array.from(document.querySelectorAll("button")).some(button => button.textContent.trim() === "Download CSV" && !button.disabled)'), 'Café report did not load');
  await evaluate(`(() => {
    window.cafeDownloads = [];
    const click = HTMLAnchorElement.prototype.click;
    HTMLAnchorElement.prototype.click = function () {
      if (!this.download || !this.href.startsWith('blob:')) return click.call(this);
      window.cafeDownloads.push(this.download);
    };
  })()`);
  for (const [button, extension] of [['Download CSV', '.csv'], ['Download PDF', '.pdf'], ['Download Word', '.docx']]) {
    await clickText(button);
    await waitFor(() => evaluate('window.cafeDownloads.some(name => name.endsWith(' + JSON.stringify(extension) + '))'), 'Missing Café report export ' + extension);
  }
  // Simulate a bookmarked legacy entry within the active browser session.
  await evaluate(`(() => {
    history.pushState({ idx: (history.state?.idx ?? 0) + 1 }, '', '/cafe-portal/admin/orders?source=legacy#orders');
    window.dispatchEvent(new PopStateEvent('popstate', { state: history.state }));
  })()`);
  await waitForText('All Cafe Orders');
  assert.equal(await evaluate('location.pathname + location.search + location.hash'), '/admin/orders?source=legacy#orders');
  assert.equal(await workspaceSelected('/admin/cafe/dashboard'), true);
  assert.equal(await sidebarLink('Admin navigation', '/admin/bookings', 'href'), false);
  await switchWorkspace('/admin/cafe/dashboard');
  await waitFor(async () => await dashboardMetric('Café catalogue metrics', 'Menu items') === '2', 'Café catalogue metrics did not load');
  await clickSidebar('/admin/audit-logs');
  await waitFor(() => evaluate('location.pathname === "/admin/audit-logs"'), 'Café shared navigation did not open');
  assert.equal(await workspaceSelected('/admin/cafe/dashboard'), true);
  await switchWorkspace('/admin/dashboard');
  await waitFor(async () => await dashboardMetric('Gym booking metrics', 'Total bookings') === '4', 'Gym booking metrics did not load');
  assert.equal(await sidebarLink('Admin navigation', '/admin/cafe/menu', 'href'), false);
  assert.ok(await sidebarLink('Common Administration', '/admin/audit-logs', 'href'));
  await evaluate('history.back()');
  await waitFor(async () => (await evaluate('location.pathname === "/admin/audit-logs"')) &&
    await workspaceSelected('/admin/cafe/dashboard'), 'Back did not restore the Café workspace on a shared route');
  await evaluate('history.forward()');
  await waitFor(() => workspaceSelected('/admin/dashboard'), 'Forward did not restore the Gym workspace');
  await clickSidebar('/admin/bookings');
  await waitForText('Schedule View');
  assert.equal(await sidebarLink('Admin navigation', '/admin/availability', 'href'), false);
  assert.equal(await sidebarLink('Admin navigation', '/admin/bookings', 'getAttribute("aria-current")'), 'page');

  const sidebarMetrics = selector => evaluate(`(() => {
    const panel = document.querySelector(${JSON.stringify(selector)});
    const box = element => {
      const { x, y, width, height } = element.getBoundingClientRect();
      return { x, y, width, height };
    };
    const regions = Array.from(panel.querySelectorAll('.admin-sidebar-nav'), nav => ({
      box: box(nav), top: nav.scrollTop, overflow: nav.scrollHeight - nav.clientHeight,
      horizontalOverflow: nav.scrollWidth - nav.clientWidth,
      scrollbarWidth: getComputedStyle(nav, '::-webkit-scrollbar').width,
    }));
    return { regions, header: box(panel.querySelector('header')), footer: box(panel.querySelector('footer')),
      outerTop: panel.scrollTop, outerOverflow: panel.scrollHeight - panel.clientHeight,
      websiteManagementVisible: Boolean(panel.querySelector('a[href="/admin/website"]')) };
  })()`);
  const checkSidebar = async (selector, height) => {
    const before = await sidebarMetrics(selector);
    assert.equal(before.regions.length, 1);
    assert.equal(before.websiteManagementVisible, false);
    const [region] = before.regions;
    assert.equal(region.scrollbarWidth, '5px');
    assert.equal(region.horizontalOverflow, 0);
    assert.ok(region.box.height > 0);
    assert.ok(before.header.y + before.header.height <= region.box.y);
    assert.ok(region.box.y + region.box.height <= before.footer.y);
    assert.ok(before.footer.y + before.footer.height <= height);
    assert.equal(before.outerOverflow, 0);
    return before;
  };
  const checkWorkspaceAllocation = (gym, cafe) => {
    assert.deepEqual(cafe.regions[0].box, gym.regions[0].box);
  };
  const scrollSidebar = async selector => {
    await evaluate(`document.querySelector(${JSON.stringify(selector + ' .admin-sidebar-nav')}).scrollTop=0`);
    const before = await sidebarMetrics(selector);
    const { box, top, overflow } = before.regions[0];
    assert.ok(overflow > top + 30);
    await send('Input.dispatchMouseEvent', {
      type: 'mouseWheel', x: Math.floor(box.x + box.width / 2), y: Math.floor(box.y + box.height / 2), deltaX: 0, deltaY: 45,
    });
    await waitFor(async () => (await sidebarMetrics(selector)).regions[0].top > top, 'Sidebar did not scroll');
    const after = await sidebarMetrics(selector);
    assert.deepEqual(after.header, before.header);
    assert.deepEqual(after.footer, before.footer);
    assert.equal(after.outerTop, 0);
    return after.regions[0].top;
  };
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  const gymDesktop = await checkSidebar('aside', 900);
  await switchWorkspace('/admin/cafe/dashboard');
  await waitForText('Café Dashboard');
  checkWorkspaceAllocation(gymDesktop, await checkSidebar('aside', 900));
  await switchWorkspace('/admin/dashboard');
  await waitForText('Gym Dashboard');
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 480, deviceScaleFactor: 1, mobile: false });
  const gymShort = await checkSidebar('aside', 480);
  const desktopCommonTop = await scrollSidebar('aside');
  await switchWorkspace('/admin/cafe/dashboard');
  await waitForText('Café Dashboard');
  const switchedDesktop = await checkSidebar('aside', 480);
  checkWorkspaceAllocation(gymShort, switchedDesktop);
  assert.equal(switchedDesktop.regions[0].top, desktopCommonTop);
  assert.equal(await sidebarLink('Admin navigation', '/admin/cafe/dashboard', 'getAttribute("aria-current")'), 'page');
  await switchWorkspace('/admin/dashboard');
  await waitForText('Gym Dashboard');

  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 460, deviceScaleFactor: 1, mobile: false });
  const mobileSidebar = 'dialog[open] > div';
  await evaluate('document.querySelector(\'[aria-label="Open admin navigation"]\').click()');
  await waitFor(() => evaluate('Boolean(document.querySelector("dialog[open] .admin-sidebar-nav"))'), 'Mobile workspace drawer did not open');
  const gymMobile = await checkSidebar(mobileSidebar, 460);
  const drawerCommonTop = await scrollSidebar(mobileSidebar);
  await sidebarLink('Business workspace', '/admin/cafe/dashboard', 'focus()');
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
  await waitForText('Café Dashboard');
  assert.equal(await evaluate('Boolean(document.querySelector("dialog[open]"))'), false);
  assert.equal(await evaluate('document.documentElement.scrollWidth === document.documentElement.clientWidth'), true);
  await evaluate('document.querySelector(\'[aria-label="Open admin navigation"]\').click()');
  await waitFor(() => evaluate('Boolean(document.querySelector("dialog[open] .admin-sidebar-nav"))'), 'Mobile workspace drawer did not reopen');
  await waitFor(async () => (await sidebarMetrics(mobileSidebar)).regions[0].top === drawerCommonTop,
    'Common Administration lost its scroll position when switching workspaces in the drawer');
  checkWorkspaceAllocation(gymMobile, await checkSidebar(mobileSidebar, 460));
  await sidebarLink('Common Administration', '/admin/page-settings', 'focus()');
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
  assert.ok(await evaluate(`(() => {
    const link = document.activeElement;
    const nav = link.closest('nav[aria-label="Admin navigation"]');
    if (!nav || link.getAttribute('href') !== '/admin/audit-logs') return false;
    const bounds = nav.getBoundingClientRect();
    const item = link.getBoundingClientRect();
    return item.top >= bounds.top && item.bottom <= bounds.bottom;
  })()`), 'Keyboard focus did not reveal the common administration link');
  await evaluate('document.querySelector(\'[aria-label="Close admin navigation"]\').click()');
  assert.equal(await evaluate('Boolean(document.querySelector("dialog[open]"))'), false);
  assert.equal(await evaluate('document.activeElement.getAttribute("aria-label")'), 'Open admin navigation');
  await evaluate('document.querySelector(\'[aria-label="Open admin navigation"]\').click()');
  await waitFor(() => evaluate('Boolean(document.querySelector("dialog[open] .admin-sidebar-nav"))'), 'Mobile drawer did not open for Page Settings');
  assert.equal(await sidebarLink('Common Administration', '/admin/page-settings', 'textContent.trim()'), 'Page Settings');
  await clickSidebar('/admin/page-settings');
  await waitFor(() => evaluate('location.pathname === "/admin/page-settings" && document.querySelector("main h1")?.textContent === "Page Settings"'),
    'Page Settings link did not open the existing editor');
  assert.equal(await evaluate('document.querySelector(".admin-shell > div > header h1")?.textContent'), 'Page Settings');
  assert.equal(calls.filter(call => call.path === '/api/admin/auth/login').length, loginCount + 1);
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 480, deviceScaleFactor: 1, mobile: false });
  const desktopShell = 'document.getElementById("admin-desktop-sidebar")';
  const mainWidth = () => evaluate('document.querySelector(".admin-shell main").offsetWidth');
  const expandedMainWidth = await mainWidth();
  await waitFor(() => evaluate(`Boolean(${desktopShell}.querySelector(".portal-brand-logo"))`), 'Sidebar logo slot missing');
  assert.deepEqual(await evaluate(`(() => {
    const header = ${desktopShell}.querySelector('header');
    const logo = header.querySelector('.portal-brand-logo');
    return [logo.offsetWidth, logo.offsetHeight, header.querySelector('.portal-brand-wordmark').textContent,
      header.textContent.includes('Operations workspace') || header.textContent.includes('Colombo')];
  })()`), [48, 48, '.FitPod', false]);
  await toggleAdminSidebar();
  await waitFor(() => evaluate(`${desktopShell}.offsetWidth === 72`), 'Admin sidebar did not collapse');
  assert.equal(await mainWidth(), expandedMainWidth + 176);
  assert.equal(await evaluate(`(() => {
    const logo = ${desktopShell}.querySelector('.portal-brand-logo');
    return logo.querySelector('img')?.alt ?? logo.querySelector('.portal-brand-fallback')?.getAttribute('aria-label');
  })()`), '.FitPod');
  for (const [nav, path, label] of [
    ['Admin navigation', '/admin/cafe/menu', 'Menu Management'],
    ['Common Administration', '/admin/page-settings', 'Page Settings'],
    ['Business workspace', '/admin/dashboard', 'Gym'],
  ]) {
    assert.equal(await sidebarLink(nav, path, 'title'), label);
    assert.equal(await sidebarLink(nav, path, 'querySelector("span").className'), 'sr-only');
  }
  assert.equal(await sidebarLink('Common Administration', '/admin/page-settings', 'getAttribute("aria-current")'), 'page');
  await scrollSidebar('aside');
  await switchWorkspace('/admin/dashboard');
  await waitFor(() => workspaceSelected('/admin/dashboard'), 'Collapsed rail did not switch to Gym');
  await switchWorkspace('/admin/cafe/dashboard');
  await waitFor(() => workspaceSelected('/admin/cafe/dashboard'), 'Collapsed rail did not switch to Café');
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 460, deviceScaleFactor: 1, mobile: false });
  await evaluate('document.querySelector(\'[aria-label="Open admin navigation"]\').click()');
  await waitFor(() => evaluate('Boolean(document.querySelector("dialog[open]"))'), 'Mobile drawer did not open from collapsed layout');
  assert.equal(await sidebarLink('Business workspace', '/admin/dashboard', 'querySelector("span").className'), '');
  assert.equal(await evaluate('Boolean(document.querySelector("dialog[open] button[aria-expanded]"))'), false);
  await switchWorkspace('/admin/dashboard');
  await waitForText('Gym Dashboard');
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 480, deviceScaleFactor: 1, mobile: false });
  assert.equal(await evaluate(`${desktopShell}.offsetWidth`), 72);
  const collapsedMainWidth = await mainWidth();
  await toggleAdminSidebar();
  assert.equal(await evaluate(`${desktopShell}.offsetWidth`), 248);
  assert.equal(await mainWidth(), collapsedMainWidth - 176);
  await toggleAdminSidebar();
  const logoutButton = `${desktopShell}.querySelector('footer button')`;
  const logoutColors = () => evaluate(`(() => {
    const { color, backgroundColor } = getComputedStyle(${logoutButton});
    return [color, backgroundColor];
  })()`);
  const idleLogout = await logoutColors();
  assert.notEqual(idleLogout[1], 'rgba(0, 0, 0, 0)');
  const logoutPoint = await evaluate(`(() => { const box = ${logoutButton}.getBoundingClientRect();
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 }; })()`);
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', ...logoutPoint });
  await waitFor(async () => (await logoutColors())[1] !== idleLogout[1], 'Logout background did not strengthen on hover');
  assert.equal((await logoutColors())[0], 'rgb(255, 100, 100)');
  const logoutsBeforeRail = calls.filter(call => call.path === '/api/admin/auth/logout').length;
  await evaluate(`${logoutButton}.focus()`);
  assert.equal(await evaluate(`document.activeElement === ${logoutButton}`), true);
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key: ' ', code: 'Space', windowsVirtualKeyCode: 32, text: ' ' });
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key: ' ', code: 'Space', windowsVirtualKeyCode: 32 });
  await waitFor(() => calls.filter(call => call.path === '/api/admin/auth/logout').length > logoutsBeforeRail,
    'Collapsed Logout did not submit from the keyboard');
  await waitForText('Admin Login');
  assert.equal(calls.filter(call => call.path === '/api/admin/auth/logout').length, logoutsBeforeRail + 1);
  console.log('Mocked Chrome verification passed for Admin workspaces, Booking, Customer, Café and Inventory routes at ' + widths.join(', ') + 'px.');
  }
  }
} catch (error) {
  verificationError = error;
  throw error;
} finally {
  const cleanupErrors = [];
  availabilityFixture?.release();
  reportingFixture?.releaseSummary();
  reportingFixture?.releaseLate();
  holdIdentity?.resolve();
  holdRefresh?.resolve();
  if (browser && browser.exitCode === null && !browser.signalCode) {
    try {
      if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ id: 999999, method: 'Browser.close' }));
      else browser.kill();
      await once(browser, 'exit', { signal: AbortSignal.timeout(12_000) });
    } catch (error) {
      browser.kill();
      cleanupErrors.push(new Error('Chromium fixture shutdown did not complete.', { cause: error }));
    }
  }
  browserControl?.close();
  socket?.close();
  server?.httpServer?.closeAllConnections();
  try { await server?.close(); } catch (error) { cleanupErrors.push(error); }
  for (const cleanup of fixtureCleanup) {
    try { await cleanup(); } catch (error) { cleanupErrors.push(error); }
  }
  const resolved = await realpath(profile);
  assert.equal(dirname(resolved), temp);
  assert.ok(basename(resolved).startsWith('fitpod-admin-browser-'));
  try { await rm(resolved, { recursive: true, force: true, maxRetries: 8, retryDelay: 150 }); }
  catch (error) { cleanupErrors.push(error); }
  if (cleanupErrors.length && verificationError) console.error('Fixture cleanup also failed:', cleanupErrors.map(error => error.message));
  if (cleanupErrors.length && !verificationError) throw new AggregateError(cleanupErrors, 'Fixture cleanup failed.');
}
