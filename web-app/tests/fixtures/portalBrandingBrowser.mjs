import assert from 'node:assert/strict';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createInitialHeaderContent, createInitialFooterContent } from '../../src/shared/models/website-content/websiteContentContract.js';

const firstLogo = '/api/branding-fixture/first.svg';
const nextLogo = '/api/branding-fixture/published.svg';
const draftLogo = '/api/branding-fixture/draft.svg';
const brokenLogo = '/api/branding-fixture/missing.svg';
const readPath = '/api/website-contents';

export function createPortalBrandingFixture() {
  let publishedLogo = firstLogo;
  return {
    publish(logo) { publishedLogo = logo; },
    respond(path, res) {
      if (path === readPath) {
        const header = createInitialHeaderContent();
        header.sections.brand = { wordmark: 'CMS public wordmark', logoReference: publishedLogo };
        const draft = createInitialHeaderContent();
        draft.sections.brand.logoReference = draftLogo;
        const data = [{ content_key: 'shared-footer', content: createInitialFooterContent() }];
        if (publishedLogo) data.push({ content_key: 'shared-header', content: header, draft_content: draft });
        res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
        res.end(JSON.stringify({ success: true, data }));
        return true;
      }
      if (![firstLogo, nextLogo, draftLogo].includes(path)) return false;
      res.writeHead(200, { 'Content-Type': 'image/svg+xml' });
      res.end('<svg xmlns="http://www.w3.org/2000/svg" width="80" height="28"><rect width="80" height="28" rx="4" fill="#b6ff00"/></svg>');
      return true;
    },
  };
}

export async function checkPortalBranding({ send, evaluate, navigate, waitFor, calls, temp, branding, submitAdmin }) {
  const directory = await mkdtemp(join(temp, 'fitpod-sidebar-brand-review-'));
  const size = width => send('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: false });
  const theme = value => send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value }] });
  const get = selector => `document.querySelector(${JSON.stringify(selector)})`;
  const click = selector => evaluate(`${get(selector)}.click()`);
  const ready = selector => waitFor(() => evaluate(`Boolean(${get(selector)})`), 'Missing ' + selector);
  const logoIs = (root, src) => waitFor(() => evaluate(`(() => {
    const img = ${get(root + ' .portal-brand img')};
    return img?.getAttribute('src') === ${JSON.stringify(src)} && img.complete && img.naturalWidth === 80;
  })()`), 'Published logo did not load in ' + root);
  const readCount = () => calls.filter(call => call.path === readPath).length;
  const refresh = async () => {
    const before = readCount();
    await evaluate('window.dispatchEvent(new Event("focus")); window.dispatchEvent(new Event("focus")); true');
    await waitFor(() => readCount() > before, 'Focus did not refresh published branding');
    assert.equal(readCount(), before + 1, 'Concurrent refreshes must share one request');
  };
  const verifyWordmark = async (root, mode) => {
    const wordmark = get(root + ' .portal-brand-wordmark');
    assert.equal(await evaluate(`${wordmark}.textContent`), '.FitPod');
    assert.equal(await evaluate(`getComputedStyle(${wordmark}).color`), mode === 'light' ? 'rgb(23, 23, 23)' : 'rgb(255, 255, 255)');
    assert.equal(await evaluate(`${wordmark}.firstElementChild.textContent`), '.');
    assert.equal(await evaluate(`getComputedStyle(${get(root + ' .portal-brand img')}).objectFit`), 'cover');
    assert.equal(await evaluate(`${get(root + ' .portal-brand-logo')}.getBoundingClientRect().width`), 48);
  };

  for (const portal of ['admin', 'staff']) {
    const label = portal === 'admin' ? 'admin' : 'Staff';
    const sidebar = '#' + portal + '-desktop-sidebar';
    const drawer = portal === 'admin' ? '#admin-drawer' : '#staff-navigation-drawer';
    branding.publish(firstLogo);
    await size(1440);
    await theme('dark');
    await navigate('/' + portal + '/profile');
    if (portal === 'admin') {
      await ready('#admin-email');
      await submitAdmin();
    } else {
      await ready('#staff-password');
      await evaluate(`(() => {
        const form = document.querySelector('main form');
        form.elements.email.value = 'staff@example.invalid';
        form.elements.password.value = 'fixture password';
        form.requestSubmit();
      })()`);
    }
    await ready(sidebar);
    await logoIs(sidebar, firstLogo);
    await verifyWordmark(sidebar, 'dark');
    const nav = sidebar + ' nav[aria-label="' + (portal === 'admin' ? 'Admin' : 'Staff') + ' navigation"]';
    const links = () => evaluate(`[...${get(nav)}.querySelectorAll('a')].map(a => a.getAttribute('href'))`);
    const beforeLinks = await links();
    if (portal === 'staff') assert.deepEqual(beforeLinks, ['/staff/dashboard']);
    await theme('light');
    await verifyWordmark(sidebar, 'light');
    await click('[aria-label="Collapse ' + label + ' sidebar"]');
    await logoIs(sidebar, firstLogo);
    assert.equal(await evaluate(`Boolean(${get(sidebar + ' .portal-brand-wordmark')})`), false);
    assert.equal(await evaluate(`${get(sidebar + ' .portal-brand img')}.alt`), '.FitPod');
    await click('[aria-label="Expand ' + label + ' sidebar"]');

    branding.publish(nextLogo);
    await refresh();
    await logoIs(sidebar, nextLogo);
    assert.deepEqual(await links(), beforeLinks);
    const { data } = await send('Page.captureScreenshot', { format: 'png' });
    await writeFile(join(directory, portal + '-desktop.png'), Buffer.from(data, 'base64'));

    await size(390);
    await theme('dark');
    const openReads = readCount();
    await click('[aria-label="Open ' + label + ' navigation"]');
    await logoIs(drawer, nextLogo);
    await verifyWordmark(drawer, 'dark');
    assert.equal(readCount(), openReads, 'Drawer uses the already-loaded published logo');
    assert.ok(await evaluate('document.documentElement.scrollWidth <= innerWidth'));
    const shot = await send('Page.captureScreenshot', { format: 'png' });
    await writeFile(join(directory, portal + '-mobile.png'), Buffer.from(shot.data, 'base64'));

    for (const logo of [brokenLogo, null]) {
      branding.publish(logo);
      await refresh();
      await ready(drawer + ' .portal-brand-fallback');
      assert.equal(await evaluate(`${get(drawer + ' .portal-brand-logo')}.getBoundingClientRect().width`), 48);
      assert.equal(await evaluate(`${get(drawer + ' .portal-brand-wordmark')}.textContent`), '.FitPod');
      if (logo) {
        branding.publish(nextLogo);
        await refresh();
        await logoIs(drawer, nextLogo);
      }
    }
  }
  assert.ok(calls.filter(call => call.path === readPath).every(call => !call.authorization));
  assert.ok(!calls.some(call => call.path === draftLogo || call.path.startsWith('/api/admin/website-contents')));
  console.log('Published branding Chrome suite passed for both portals, 2 themes, expanded/collapsed/mobile, refresh and fallback. Screenshots: ' + directory);
}
