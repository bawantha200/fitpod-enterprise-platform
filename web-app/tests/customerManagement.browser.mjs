import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';
import react from '@vitejs/plugin-react';
import tailwind from '@tailwindcss/vite';

export async function exercise({ request, token }) {
  const { chromium } = createRequire(import.meta.url)('playwright-core');
  const root = fileURLToPath(new URL('../', import.meta.url));
  const entry = root + 'tests/customerFixture.jsx';
  const result = await build({
    root,
    configFile: false,
    envFile: false,
    logLevel: 'error',
    plugins: [
      react(),
      tailwind(),
      {
        name: 'fixture',
        resolveId(id) {
          if (id === entry) return id;
        },
        load(id) {
          if (id === entry)
            return `
 import {createRoot} from 'react-dom/client';
 import {MemoryRouter,Routes,Route} from 'react-router-dom';
 import {AdminSessionContext} from '../src/admin/auth/adminSessionContext.js';
 import {createPortalTransport} from '../src/shared/services/api/portalTransport.js';
 import Layout from '../src/admin/layout/AdminLayout.jsx';
 import Page from '../src/admin/features/user-management/views/pages/UserManagementPage.jsx';
 import '../src/index.css';
 const transport=createPortalTransport('admin');
 const session={request:options=>transport(options,window.fixture)};
 createRoot(document.getElementById('root')).render(<AdminSessionContext.Provider value={{session,snapshot:{user:{role:'ADMIN',name:'Fixture Admin'}}}}>
 <MemoryRouter initialEntries={['/admin/users']}><Routes><Route element={<Layout/>}><Route path="/admin/users" element={<Page/>}/></Route></Routes></MemoryRouter></AdminSessionContext.Provider>);`;
        },
      },
    ],
    build: { write: false, rollupOptions: { input: entry } },
  });
  const files = new Map(result.output.map((file) => ['/' + file.fileName, file]));
  const html =
    '<meta name="viewport" content="width=device-width, initial-scale=1"><meta charset="utf-8"><div id="root"></div>' +
    [...files]
      .map(([path, file]) =>
        file.isEntry
          ? '<script type="module" src="' + path + '"></script>'
          : path.endsWith('.css')
            ? '<link rel="stylesheet" href="' + path + '">'
            : '',
      )
      .join('');
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 950 } });
    page.setDefaultTimeout(7000);
    await page.addInitScript((value) => {
      window.fixture = value;
    }, token);
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    let fail = true,
      failChange = true;
    await page.route('**/*', async (route) => {
      const req = route.request(),
        url = new URL(req.url());
      if (url.origin !== 'https://admin.test') return route.abort();
      if (url.pathname === '/images/fitpod-logo.jpg')
        return route.fulfill({ path: root + 'public/images/fitpod-logo.jpg' });
      if (url.pathname === '/') return route.fulfill({ contentType: 'text/html', body: html });
      const file = files.get(url.pathname);
      if (file)
        return route.fulfill({
          contentType: file.code ? 'text/javascript' : 'text/css',
          body: file.code || file.source,
        });
      if (!url.pathname.startsWith('/api/admin/users')) return route.abort();
      if (fail && url.search) {
        fail = false;
        await new Promise((resolve) => setTimeout(resolve, 350));
        return route.fulfill({ status: 500, json: {} });
      }
      if (failChange && req.method() === 'PATCH') {
        failChange = false;
        return route.fulfill({ status: 500, json: {} });
      }
      const result = await request(url.pathname.slice('/api/admin/users'.length) + url.search, {
        body: req.postDataJSON() ?? undefined,
        bearer: req.headers().authorization?.slice(7),
      });
      return route.fulfill(result);
    });
    await page.goto('https://admin.test/');
    const button = (name) => page.getByRole('button', { name, exact: true });
    await page.getByText('Loading…').first().waitFor();
    await button('Retry').click();
    await button('View details for Nadia Silva').waitFor();
    await page.evaluate(() => Promise.all(Array.from(document.images, (img) => img.decode())));
    for (const [name, width, height] of [
      ['desktop', 1440, 950],
      ['tablet', 800, 1000],
      ['mobile', 390, 844],
    ]) {
      await page.setViewportSize({ width, height });
      assert.ok(
        await page.evaluate(
          () =>
            document.documentElement.scrollWidth <= innerWidth &&
            document.querySelector('main').scrollWidth <= document.querySelector('main').clientWidth,
        ),
      );
      if (name !== 'tablet')
        await page.screenshot({
          path: fileURLToPath(
            new URL('../../verification/user-management/' + name + '.png', import.meta.url),
          ),
        });
    }
    await page.getByRole('searchbox').fill('Nadia');
    await page.getByText('Customers · 1').waitFor();
    await button('Clear filters').click();
    await page.getByText('Customers · 4').waitFor();
    await button('View details for Nadia Silva').click();
    await button('Suspend account').click();
    await page.getByLabel('Reason').selectOption('Security review');
    await button('Confirm suspend').click();
    await page.getByRole('alert').waitFor();
    assert.equal(await page.getByText(/Account status updated/).count(), 0);
    await button('Confirm suspend').click();
    await page.getByText('Account status updated to Suspended.').waitFor();
    await page.locator('tr').filter({ hasText: 'Nadia Silva' }).getByText('Suspended').waitFor();
    await page.getByText('Suspended users').locator('..').getByText('2').waitFor();
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
}
