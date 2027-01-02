import assert from 'node:assert/strict';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

export async function checkPortalLoginUi({ send, evaluate, navigate, waitFor, calls, temp, pauseLogin }) {
  const directory = await mkdtemp(join(temp, 'fitpod-portal-login-review-'));
  const widths = [320, 375, 390, 430, 768, 1024, 1440, 1920];
  const palette = new Map();
  let cases = 0;
  let attempts = 0;
  let screenshots = 0;
  const snapshot = () => evaluate(`(() => {
    const page = document.querySelector('.portal-login');
    const card = document.querySelector('.portal-login-card');
    const box = card.getBoundingClientRect();
    const submit = card.querySelector('[type="submit"]');
    const input = getComputedStyle(card.querySelector('input'));
    const editorial = page.querySelector('.portal-login-editorial');
    return {
      brand: page.querySelector('.portal-login-wordmark').textContent,
      enterprise: page.querySelector('.portal-login-enterprise').textContent,
      title: card.querySelector('h1').textContent,
      editorVisible: editorial.getClientRects().length > 0,
      split: page.querySelector('.portal-login-brand').getBoundingClientRect().right <= box.left,
      fits: box.left >= 0 && box.right <= innerWidth && document.documentElement.scrollWidth <= innerWidth,
      animation: getComputedStyle(page.querySelector('.portal-login-atmosphere span')).animationName,
      duration: getComputedStyle(page.querySelector('.portal-login-atmosphere span')).animationDuration,
      accent: getComputedStyle(submit).backgroundColor,
      palette: [getComputedStyle(page).backgroundColor, getComputedStyle(card).backgroundColor,
        getComputedStyle(card).borderTopColor, getComputedStyle(card).color, input.backgroundColor,
        input.borderTopColor, getComputedStyle(card.querySelector('.portal-login-subtitle')).color],
      footer: page.querySelector('footer').textContent,
    };
  })()`);
  const media = (theme, motion = 'no-preference') => send('Emulation.setEmulatedMedia', { features: [
    { name: 'prefers-color-scheme', value: theme }, { name: 'prefers-reduced-motion', value: motion },
  ] });
  const size = (width, height = width < 768 ? 740 : 900) => send('Emulation.setDeviceMetricsOverride',
    { width, height, deviceScaleFactor: 1, mobile: false });
  await send('Emulation.setFocusEmulationEnabled', { enabled: true });
  async function key(name, code) {
    await send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: name, code: name, windowsVirtualKeyCode: code });
    await send('Input.dispatchKeyEvent', { type: 'keyUp', key: name, code: name, windowsVirtualKeyCode: code });
  }

  for (const portal of ['admin', 'staff']) {
    const title = portal === 'admin' ? 'Admin Login' : 'Staff Login';
    await navigate('/' + portal + '/profile');
    await waitFor(() => evaluate(`document.querySelector('h1')?.textContent === ${JSON.stringify(title)} &&
      document.querySelector('button[type=submit]')?.disabled === false`), title + ' ready');
    for (const theme of ['dark', 'light']) {
      await media(theme);
      for (const width of widths) {
        await size(width);
        await waitFor(() => evaluate(`innerWidth === ${width}`), 'viewport applied');
        const view = await snapshot();
        assert.equal(view.brand, '.FitPod');
        assert.equal(view.enterprise, 'ENTERPRISE');
        assert.equal(view.title, title);
        assert.equal(view.editorVisible, width >= 768);
        assert.equal(view.split, width >= 768);
        assert.ok(view.fits, `${portal} ${theme} ${width} overflow`);
        assert.equal(view.animation, 'portal-login-ambient');
        assert.equal(view.duration, '14s');
        assert.equal(view.accent, 'rgb(182, 255, 0)');
        for (const color of view.palette) {
          const [, red, green, blue] = color.match(/^rgba?\((\d+), (\d+), (\d+)/) ?? [];
          assert.ok(red !== undefined && red === green && green === blue, `${theme} should use neutral surfaces and text: ${color}`);
        }
        assert.equal(view.footer, `© ${new Date().getFullYear()} FitPod Enterprise`);
        if (portal === 'admin') palette.set(theme, view.palette);
        else assert.deepEqual(view.palette, palette.get(theme), 'portals must share theme colors');
        if (width === 1440 || (width === 390 && theme === 'dark')) {
          await delay(180);
          const { data } = await send('Page.captureScreenshot', { format: 'png' });
          await writeFile(join(directory, `${portal}-${theme}-${width}.png`), Buffer.from(data, 'base64'));
          screenshots++;
        }
        cases++;
      }
    }
    await size(320, 450);
    await media('dark', 'reduce');
    assert.equal((await snapshot()).animation, 'none');
    assert.equal(await evaluate('document.querySelector("form").checkValidity()'), false);
    await key('Tab', 9);
    await waitFor(() => evaluate('document.activeElement.name === "email" && document.activeElement.matches(":focus-visible") && getComputedStyle(document.activeElement).outlineWidth === "2px"'),
      portal + ' keyboard focus ring on email');
    await key('Tab', 9);
    assert.equal(await evaluate('document.activeElement.name'), 'password');
    await key('Tab', 9);
    assert.equal(await evaluate('document.activeElement.getAttribute("aria-label")'), 'Show password');
    await evaluate('document.activeElement.click()');
    assert.equal(await evaluate('document.querySelector("[name=password]").type'), 'text');
    assert.equal(await evaluate('document.activeElement.getAttribute("aria-label")'), 'Hide password');
    await evaluate('document.activeElement.click()');
    assert.equal(await evaluate('document.querySelector("[name=password]").type'), 'password');

    const fillAndSubmit = () => evaluate(`(() => {
      const form = document.querySelector('main form');
      const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
      for (const [name, value] of [['email', 'operator@example.invalid'], ['password', 'fixture password']]) {
        const input = form.elements[name];
        set.call(input, value);
        input.dispatchEvent(new Event('input', { bubbles: true }));
      }
      form.querySelector('[type=submit]').click();
      form.requestSubmit();
    })()`);
    const path = '/api/' + portal + '/auth/login';
    const count = () => calls.filter(call => call.path === path && call.method === 'POST').length;
    for (const status of [401, 200]) {
      const before = count();
      const release = pauseLogin(status);
      try {
        await fillAndSubmit();
        await waitFor(() => count() > before, portal + ' login request');
        assert.ok(await evaluate('document.querySelector("form").getAttribute("aria-busy") === "true" && document.querySelector("[type=submit]").disabled && Boolean(document.querySelector(".portal-login-spinner"))'));
        assert.equal(count(), before + 1);
      } finally {
        release();
      }
      if (status === 401) {
        const expected = portal === 'admin' ? 'Invalid email or password.' : 'The email or password is incorrect.';
        await waitFor(() => evaluate(`document.querySelector('[role="alert"]')?.textContent === ${JSON.stringify(expected)}`), portal + ' safe inline error');
      } else {
        await waitFor(() => evaluate(`location.pathname === '/${portal}/profile' && !document.querySelector('.portal-login')`), portal + ' authorized return path');
      }
      attempts++;
    }
  }
  console.log(`Portal login Chrome suite passed: ${cases} portal/width/theme cases, ${attempts} mocked submissions, ${screenshots} screenshots in ${directory}`);
}
