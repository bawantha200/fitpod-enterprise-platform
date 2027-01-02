import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { createInitialHeaderContent, createInitialHomePageContent } from '../../src/shared/models/website-content/websiteContentContract.js';
import { sessionMarker } from './customerSession.mjs';

const secondaryToken = sessionMarker + '-second';
const primary = { id: 'a', name: 'Alexandra'.repeat(8) + ' Longsurname', email: 'a'.repeat(125) + '@example.invalid', userType: 'CUSTOMER', accountStatus: 'ACTIVE' };
const secondary = { ...primary, id: 'b', name: 'Sam Rivera', email: 'sam@example.invalid' };
const booking = '/customer/booking/new';
const headerContent = createInitialHeaderContent();
headerContent.sections.bookingCta.label = 'Reserve Your Pod';
const homeContent = createInitialHomePageContent();
const fixtureHero = '/api/fixture-home-hero.jpg';
const fixtureHeroFile = new URL('../../public/images/registration-gym.jpg', import.meta.url);
homeContent.sections.hero.backgroundImage = fixtureHero;

export function createPublicExperienceFixture() {
  const requests = [];
  let balance = 3500;
  let walletDelay = 350;
  let profileStatus = 200;
  let logoutStatus = 200;
  let revoked = false;
  let checks = 0;

  async function respond(req, res) {
    const path = req.url.split('?')[0];
    const token = req.headers.authorization?.slice(7);
    const user = token === secondaryToken ? secondary : token === sessionMarker && !revoked ? primary : null;
    requests.push({ path, method: req.method, token });
    function json(status, data) {
      res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify({ success: status === 200, data }));
    }
    if (path === fixtureHero) {
      const image = await readFile(fixtureHeroFile);
      res.writeHead(200, { 'Content-Type': 'image/jpeg', 'Cache-Control': 'no-store' });
      return res.end(image);
    }
    if (path === '/api/website-contents') return json(200, [
      { content_key: 'shared-header', content: headerContent },
      { content_key: 'home', content: homeContent },
    ]);
    if (path === '/api/auth/profile') return json(user ? profileStatus : 401, user);
    if (path === '/api/auth/google/web/nonce') return json(200, { nonce: 'a'.repeat(43), nonceProof: 'b'.repeat(43) });
    if (path === '/api/auth/login' || path === '/api/auth/register' || path === '/api/auth/google/web') {
      revoked = false;
      return json(200, { token: sessionMarker, user: primary });
    }
    if (path === '/api/auth/logout') {
      if (logoutStatus === 200) revoked = true;
      return json(logoutStatus, null);
    }
    if (path === '/api/auth/profile/photo') {
      if (user !== secondary) return res.writeHead(204).end();
      res.writeHead(200, { 'Content-Type': 'image/gif' });
      return res.end(Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64'));
    }
    if (path === '/api/wallet') {
      const amount = user === secondary ? 987 : balance;
      await delay(walletDelay);
      return json(!user ? 401 : amount === null ? 503 : 200, { balance: amount, currency: 'LKR' });
    }
    if (path === '/api/wallet/transactions') return json(200, { transactions: [] });
    if (path === '/api/cafe/menu') return json(200, { categories: [], items: [] });
    return json(404, null);
  }

  async function check({ origin, send, evaluate, until, directory, checkNewTab, authLayoutOnly }) {
    const at = selector => `document.querySelector(${JSON.stringify(selector)})`;
    const header = 'header:has([aria-label="Main navigation"])';
    const trigger = 'button[aria-label="Customer account"]';
    const panel = '[aria-label="Customer account menu"]';
    const modal = '#booking-sign-in[open]';
    const cssBooking = header + ' [data-booking-intent]';
    const exists = selector => until(() => evaluate(`Boolean(${at(selector)})`), 'Missing ' + selector);
    const click = async selector => {
      await exists(selector);
      await evaluate(`${at(selector)}.click()`);
    };
    const nav = async path => {
      await send('Page.navigate', { url: origin + path });
      await until(() => evaluate(`location.pathname === ${JSON.stringify(path.split('?')[0])}`), 'Navigation to ' + path);
    };
    const pathIs = path => until(() => evaluate(`location.pathname === ${JSON.stringify(path)}`), 'Expected ' + path);
    const has = (selector, value) => until(() => evaluate(`${at(selector)}?.textContent.includes(${JSON.stringify(value)})`), 'Missing text ' + value);
    const size = width => send('Emulation.setDeviceMetricsOverride', { width, height: width < 768 ? 790 : 940, deviceScaleFactor: 1, mobile: false });
    const shot = async (name, selector) => {
      await delay(180);
      const clip = selector ? await evaluate(`(() => {
        const { x, y, width, height } = ${at(selector)}.getBoundingClientRect();
        return { x: x + scrollX, y: y + scrollY, width, height, scale: 1 };
      })()`) : undefined;
      const image = await send('Page.captureScreenshot', { format: 'png', clip });
      await writeFile(join(directory, name + '.png'), Buffer.from(image.data, 'base64'));
    };
    async function key(name, code) {
      for (const type of ['keyDown', 'keyUp']) await send('Input.dispatchKeyEvent', { type, key: name, code: name, windowsVirtualKeyCode: code });
    }
    function verify(value, message) {
      assert.ok(value, message);
      checks++;
    }
    const noOverflow = selector => evaluate(`(() => {
      const b = ${at(selector)}.getBoundingClientRect();
      return b.left >= 0 && b.right <= innerWidth + 1 && document.documentElement.scrollWidth <= innerWidth;
    })()`);
    const customer = token => evaluate(`localStorage.setItem('fitpod_token', ${JSON.stringify(token)});
      window.dispatchEvent(new StorageEvent('storage', { key: 'fitpod_token' })); true`);
    const open = async () => { await click(trigger); await exists(panel); };
    const close = async () => {
      await key('Escape', 27);
      await until(() => evaluate(`!${at(panel)}`), 'Menu Escape');
      verify(await evaluate(`document.activeElement === ${at(trigger)}`), 'Avatar focus restored');
    };
    await send('Page.addScriptToEvaluateOnNewDocument', { source: `(() => {
      let callback;
      window.google = { accounts: { id: {
        initialize(options) { callback = options.callback; },
        renderButton(host, options) {
          const button = document.createElement('button');
          button.type = 'button';
          button.dataset.fakeGoogle = '';
          button.textContent = 'Fixture Google sign-in';
          button.onclick = () => {
            options.click_listener();
            callback({ credential: 'fixture only', state: options.state });
          };
          host.append(button);
        },
      } } };
    })()` });
    for (const width of [768, 320, 375, 390, 430, 1024, 1440, 1920]) {
      const height = width === 320 ? 500 : width < 768 ? 790 : 1120;
      await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
      const next = '%2Fcustomer%2Fhome';
      const geometry = () => evaluate(`(() => {
        const [intro, card] = document.querySelectorAll('main section');
        const form = card.querySelector('form').getBoundingClientRect();
        const footer = document.querySelector('footer').getBoundingClientRect();
        const nav = document.querySelector('[aria-label="Main navigation"]');
        const a = intro.getBoundingClientRect(), b = card.getBoundingClientRect();
        const main = card.closest('main').getBoundingClientRect();
        return {
          shared: [a.x, a.y, a.width, b.x, b.y, b.width, form.width, getComputedStyle(document.querySelector('main').parentElement).backgroundColor],
          viewport: document.documentElement.clientWidth,
          centered: Math.abs((a.width ? a.left : b.left) + b.right - main.left - main.right) <= 2,
          footerFits: footer.top >= b.bottom && footer.bottom >= innerHeight - 1,
          navVisible: nav.getClientRects().length > 0,
          bannerHidden: getComputedStyle(intro).display === 'none' && a.height === 0,
          formGap: b.top - nav.closest('header').getBoundingClientRect().bottom,
          image: getComputedStyle(intro.firstElementChild).backgroundImage,
        };
      })()`);
      const heroRequests = () => requests.filter(request => request.path === fixtureHero).length;
      async function verifyLayout(label, previousRequests) {
        await has(cssBooking, 'Reserve Your Pod');
        if (width >= 768) {
          try {
            await until(() => heroRequests() > previousRequests,
              label + ' published hero loads at ' + width);
          } catch (error) {
            throw new Error(error.message + ': ' + JSON.stringify(await geometry()), { cause: error });
          }
        }
        const layout = await geometry();
        verify(layout.footerFits && layout.centered && await noOverflow('main'),
          label + ' footer and page fit at ' + width + ': ' + JSON.stringify(layout));
        verify(layout.navVisible === (width >= 1280), label + ' uses the public navigation breakpoint at ' + width);
        verify(width < 768
          ? layout.bannerHidden && layout.image === 'none' && heroRequests() === previousRequests && layout.formGap >= 0 && layout.formGap <= 24
          : !layout.bannerHidden && layout.image.includes(fixtureHero) && layout.shared[0] < layout.shared[3],
        label + ' uses the correct banner and form layout at ' + width + ': ' + JSON.stringify(layout));
        return layout;
      }
      const beforeSignUp = heroRequests();
      await nav('/register?next=' + next);
      await exists('#registration-title');
      const reference = await verifyLayout('Sign Up', beforeSignUp);
      if ([390, 1440].includes(width)) await shot('sign-up-' + width);
      const beforeSignIn = heroRequests();
      await nav('/login?next=' + next);
      await exists('#login-title');
      await has(cssBooking, 'Reserve Your Pod');
      verify(await evaluate(`document.title === 'Sign In | FitPod' && ${at('#login-title')}.textContent === 'Sign In'
        && ${at('main a[href^="/register"]')}.textContent === 'Sign Up'`), 'Customer sign-in terminology');
      const login = await verifyLayout('Sign In', beforeSignIn);
      if ([390, 1440].includes(width)) await shot('sign-in-' + width);
      // The taller Sign Up form can introduce a desktop scrollbar.
      const gutterDifference = Math.abs(login.viewport - reference.viewport);
      verify(login.shared.every((value, i) => typeof value === 'number'
        ? Math.abs(value - reference.shared[i]) <= gutterDifference
        : value === reference.shared[i]),
        'Login matches Register layout at ' + width + ': ' + JSON.stringify({ login, reference }));
      verify(await evaluate(`Boolean(document.querySelector('footer nav[aria-label="Legal"]') &&
        document.querySelector('main a[href="/forgot-password"]') &&
        document.querySelector('main a[href="/register?next=${next}"]') &&
        !document.querySelector('main form').checkValidity())`), 'Login retains legal footer, next, recovery and required fields');
      if (width === 390) {
        const toggle = '[aria-label="Open navigation menu"]';
        await exists(toggle);
        await evaluate(`${at(toggle)}.focus(); ${at(toggle)}.click()`);
        await exists('[aria-label="Mobile navigation"] a[href="/services"]');
        await key('Escape', 27);
        await until(() => evaluate('!document.querySelector(\'[aria-label="Mobile navigation"]\')'), 'Login mobile navigation closes');
        checks++;
      }
    }
    await size(1440);
    await nav('/');
    await has(cssBooking, 'Reserve Your Pod');
    verify(await evaluate(`getComputedStyle(document.querySelector('section#home')).backgroundImage.includes(${JSON.stringify(fixtureHero)})`),
      'Public Home renders the same published hero image');
    if (authLayoutOnly) {
      console.log(`Auth layout Chrome suite passed: ${checks} checks across Sign In and Sign Up at 8 widths, 4 screenshots.`);
      return;
    }
    await shot('guest-desktop');
    for (const width of [320, 375, 390, 768, 1024, 1440, 1920]) {
      await size(width);
      verify(await noOverflow(header), 'Guest header fits ' + width);
      verify(await evaluate(`${at(cssBooking)}.getBoundingClientRect().right <= ${at(header + ' a[href="/login"]')}.getBoundingClientRect().left`), 'Booking precedes Log In');
      await click(cssBooking);
      await exists(modal);
      verify(await noOverflow(modal), 'Booking dialog fits ' + width);
      verify(await evaluate(`(() => {
        const action = ${at(modal + ' a[href^="/login"]')};
        return action.textContent === 'Sign In to Book Your Pod' && action.scrollWidth <= action.clientWidth;
      })()`), 'Booking sign-in action fits ' + width);
      verify(await evaluate(`document.activeElement.id === 'booking-sign-in-title'`), 'Booking dialog initial focus');
      if (width === 390) await shot('booking-modal-mobile');
      if (width === 1440) await shot('booking-modal-desktop');
      await key('Escape', 27);
      await until(() => evaluate(`!${at(modal)}`), 'Booking Escape');
      verify(await evaluate(`document.activeElement === ${at(cssBooking)}`), 'Booking trigger focus restored');
    }
    await click(cssBooking);
    await exists(modal);
    for (let step = 0; step < 6; step++) {
      await key('Tab', 9);
      verify(await evaluate(`document.activeElement === document.body || ${at(modal)}.contains(document.activeElement)`),
        'Modal keyboard traversal does not reach background controls');
    }
    for (const type of ['mousePressed', 'mouseReleased']) {
      await send('Input.dispatchMouseEvent', { type, x: 2, y: 2, button: 'left', clickCount: 1 });
    }
    await until(() => evaluate(`!${at(modal)}`), 'Booking backdrop dismissal');
    verify(await evaluate(`document.activeElement === ${at(cssBooking)}`), 'Backdrop dismissal restores booking focus');
    for (const route of ['/', '/about', '/services', '/our-pod']) {
      await nav(route);
      await click('main section [data-booking-intent]');
      await exists(modal);
      checks++;
    }
    await nav('/');
    await click(cssBooking);
    await click(modal + ' a[href^="/register"]');
    await pathIs('/register');
    verify(await evaluate(`new URLSearchParams(location.search).get('next') === '${booking}'`), 'Registration next');
    await click('a[href^="/login?next"]');
    await exists('#login-email');
    verify(await evaluate(`new URLSearchParams(location.search).get('next') === '${booking}'`), 'Registration to login preserves next');
    await evaluate(`document.querySelector('#login-email').value = 'alex@example.invalid';
      document.querySelector('#login-password').value = 'fixture only';
      document.querySelector('main form').requestSubmit(); true`);
    await pathIs(booking);
    checks++;
    await nav('/');
    await exists(trigger);
    await shot('authenticated-desktop');
    await checkNewTab('/about', `Boolean(${at(trigger)})`);
    checks++;
    for (const width of [320, 375, 390, 768, 1024, 1440, 1920]) {
      await size(width);
      await open();
      verify(await noOverflow(panel), 'Account menu fits ' + width);
      verify(await evaluate(`${at(cssBooking)}.getBoundingClientRect().right <= ${at(trigger)}.getBoundingClientRect().left`), 'Booking precedes avatar');
      verify(await evaluate(`${at(panel + ' [title]')}.scrollWidth > ${at(panel + ' [title]')}.clientWidth`), 'Long display name is constrained');
      await has(panel, primary.email);
      await has(panel, '3,500.00');
      if (width === 1440) {
        await shot('account-dropdown');
        await shot('wallet-card', panel + ' a[href="/wallet"]');
      }
      await close();
      if (width === 390) {
        const navigation = '[aria-label="Mobile navigation"]';
        const toggle = '[aria-label="Open navigation menu"]';
        await click(toggle);
        await exists(navigation);
        verify(await noOverflow(navigation), 'Mobile navigation fits beside authenticated account actions');
        await shot('mobile-authenticated');
        await key('Escape', 27);
        verify(await evaluate(`!${at(navigation)} && document.activeElement === ${at(toggle)}`), 'Mobile navigation closes and restores focus');
      }
    }
    await open();
    await click(panel + ' a[href="/customer/home"]');
    await pathIs('/customer/home');
    await nav('/');
    await exists(trigger);
    await click(cssBooking);
    await pathIs(booking);
    verify(await evaluate(`!${at(modal)}`), 'Authenticated booking skips modal');
    await send('Page.navigate', { url: origin + '/login?next=' + encodeURIComponent('/wallet') });
    await pathIs('/wallet');
    await send('Page.navigate', { url: origin + '/register?next=' + encodeURIComponent('//example.invalid') });
    await pathIs('/customer/home');
    checks += 2;
    await nav('/cafe');
    await exists('#cafe-menu');
    await click('main a[href="/cafe-order"]');
    await pathIs('/cafe-order');
    checks++;
    await nav('/');
    await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
    await open();
    verify(await evaluate(`getComputedStyle(${at(panel)}).transitionDuration === '0s'`), 'Reduced motion suppresses dropdown animation');
    await evaluate('document.querySelector("main").dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }))');
    await until(() => evaluate(`!${at(panel)}`), 'Account outside pointer dismissal');
    checks++;
    await send('Emulation.setEmulatedMedia', { features: [] });
    balance = 0;
    await open();
    await has(panel, 'Loading balance');
    await has(panel, '0.00');
    verify(await evaluate(`${at(panel)}.textContent.includes('LKR')`), 'Currency code present');
    await close();
    balance = null;
    await open();
    await has(panel, 'Temporarily unavailable');
    verify(await evaluate(`!${at(panel)}.textContent.includes('0.00')`), 'Failure is distinct from zero');
    balance = 9876543210.45;
    await evaluate(`[...${at(panel)}.querySelectorAll('button')].find(b => b.textContent === 'Retry balance').click()`);
    await has(panel, '9,876,543,210.45');
    verify(await noOverflow(panel), 'Large wallet balance fits');
    await click(panel + ' a[href="/wallet"]');
    await pathIs('/wallet');
    await nav('/');
    walletDelay = 900;
    await open();
    await customer(secondaryToken);
    await until(() => evaluate(`!${at(panel)}`), 'Account switch clears old wallet');
    await open();
    await has(panel, secondary.email);
    await exists(trigger + ' img');
    await has(panel, '987.00');
    verify(await evaluate(`!${at(panel)}.textContent.includes('9,876,543,210.45')`), 'Late balance never renders in new account');
    await customer(sessionMarker);
    await until(() => evaluate(`!${at(panel)}`), 'Switch to original customer');
    await open();
    logoutStatus = 503;
    const logoutButton = () => evaluate(`[...${at(panel)}.querySelectorAll('button')].find(b => b.textContent === 'Sign Out').click()`);
    await logoutButton();
    await has(panel, 'Sign-out could not be confirmed');
    logoutStatus = 200;
    await logoutButton();
    await exists(header + ' a[href="/login"]');
    verify(await evaluate(`localStorage.getItem('fitpod_token') === null && !${at(panel)}`), 'Logout clears the customer session and wallet');
    await send('Page.navigate', { url: origin + '/wallet' });
    await pathIs('/login');
    await nav('/cafe');
    await click('main a[href^="/login?next="]');
    await exists('#login-email');
    verify(await evaluate('new URLSearchParams(location.search).get("next") === "/cafe-order"'), 'Guest Café ordering retains its destination');
    await nav('/register?next=' + encodeURIComponent(booking));
    await exists('#registration-title');
    await evaluate(`(() => {
      const form = document.querySelector('main form');
      for (const [key, value] of Object.entries({ name: 'Fixture Customer', email: 'new@example.invalid',
        password: 'fixture password', confirmPassword: 'fixture password' })) form.elements[key].value = value;
      form.requestSubmit();
    })()`);
    await pathIs(booking);
    verify(requests.some(request => request.path === '/api/auth/register'), 'Registration returns directly to booking');
    await nav('/');
    await open();
    await logoutButton();
    await exists(header + ' a[href="/login"]');
    await nav('/login?next=' + encodeURIComponent(booking));
    await click('[data-fake-google]');
    await pathIs(booking);
    verify(requests.some(request => request.path === '/api/auth/google/web'), 'Google popup callback returns directly to booking');
    await nav('/');
    await open();
    await logoutButton();
    await exists(header + ' a[href="/login"]');
    revoked = false;
    profileStatus = 503;
    await customer(sessionMarker);
    await exists('button[aria-label="Retry checking your customer session"]');
    verify(await evaluate(`!${at(header + ' a[href="/login"]')}`), 'Temporary restoration failure is not a guest state');
    profileStatus = 200;
    await click('button[aria-label="Retry checking your customer session"]');
    await exists(trigger);
    await send('Page.reload');
    await exists(trigger);
    checks++;
    profileStatus = 401;
    await send('Page.reload');
    await exists(header + ' a[href="/login"]');
    verify(await evaluate('localStorage.getItem("fitpod_token") === null'), 'Confirmed revocation clears stored session');
    const expired = 'fixture.' + Buffer.from('{"exp":1}').toString('base64url') + '.expired';
    await customer(expired);
    await until(() => evaluate('localStorage.getItem("fitpod_token") === null'), 'Expired session rejected by server');
    verify(await evaluate(`Boolean(${at(header + ' a[href="/login"]')})`), 'Expired session returns to guest navigation');
    verify(!requests.some(({ method, path }) => method === 'POST' && /booking|hold/.test(path)), 'Booking navigation creates no booking or hold');
    console.log(`Public experience Chrome suite passed: ${checks} checks, 8 widths, 11 screenshots, mocked endpoints only.`);
  }
  return { respond, check };
}
