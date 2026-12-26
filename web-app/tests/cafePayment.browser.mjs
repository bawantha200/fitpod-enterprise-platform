// MOCKED customer UI only. Temporary routes and synthetic financial inputs exist only in this test.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { build, preview } from 'vite';

const id = '11223344-aaaa-4444-9999-123456789abc';
const temp = await mkdtemp(join(tmpdir(), 'fitpod-cafe-payment-test-'));
function cls(shifts) {
  let max = 0, first = 0, last = 0, sum = 0;
  for (const { ms, score, input } of shifts) {
    if (input) continue;
    if (!sum || ms - last >= 1000 || ms - first >= 5000) { sum = 0; first = ms; }
    sum += score;
    last = ms;
    max = Math.max(max, sum);
  }
  return max;
}
const path = '/customer/cafe/orders/' + id + '/payment';
const outDir = join(temp, 'dist');
await build({
  envDir: false, logLevel: 'error', build: { outDir },
  plugins: [{
    name: 'mocked-cafe-payment-only', enforce: 'pre',
    transform(code, file) {
      if (file.endsWith('/services/auth/authService.js')) return `
        export default {getToken: () => true, getCurrentUser: () => ({userType:'CUSTOMER',name:'Test'})};`;
      if (file.endsWith('/payment/viewmodels/useCafePayment.js')) {
        return code.replace("import adapter from '../services/cafePaymentAdapter';", `
          import disabled, { createCafeAdapter } from '../services/cafePaymentAdapter';
          const adapter = window.testInputs ? createCafeAdapter(window.testInputs) : disabled;`);
      }
      if (!file.endsWith('/src/main.jsx')) return;
      return `
        import { createRoot } from 'react-dom/client';
        import { BrowserRouter, Routes, Route } from 'react-router-dom';
        import './index.css';
        import CustomerLayout from './customer/layout/CustomerLayout';
        import CafePayment from './customer/features/payment/views/CafePayment';
        const path = '/customer/cafe/orders/:orderId/payment';
        createRoot(document.getElementById('root')).render(<BrowserRouter>
          <Routes><Route element={<CustomerLayout/>}>
            <Route path={path} element={<CafePayment/>}/>
            <Route path={path + '/confirmation'} element={<CafePayment screen="confirmation"/>}/>
            <Route path={path + '/receipt'} element={<CafePayment screen="receipt"/>}/>
          </Route></Routes></BrowserRouter>);
      `;
    },
    transformIndexHtml(html) {
      return html.replace('customer\\/(login|', 'customer\\/(cafe\\/orders\\/[^/]+\\/payment(\\/(confirmation|receipt))?|login|');
    },
  }],
});
let requests = 0;
const app = await preview({
  configFile: false, envDir: false, build: { outDir },
  preview: { host: '127.0.0.1', port: 0 },
  plugins: [{ name: 'block-all-api', configurePreviewServer(server) {
    server.middlewares.use('/api', (_req, res) => { requests++; res.writeHead(503).end(); });
  } }],
});
const origin = 'http://127.0.0.1:' + app.httpServer.address().port;

const out = await mkdtemp(join(tmpdir(), 'fitpod-cafe-payment-mocked-'));
const browser = spawn(process.env.FITPOD_CHROME_BINARY, ['--headless=new', '--disable-background-networking',
  '--no-first-run', '--remote-debugging-port=0', '--user-data-dir=' + join(temp, 'chrome'), 'about:blank'],
{ windowsHide: true, stdio: 'ignore' });
let ws;
async function until(fn, label) {
  for (let i = 0; i < 250; i++) {
    const result = await fn();
    if (result) return result;
    await wait(60);
  }
  throw Error(label);
}
try {
  const port = (await until(() => readFile(join(temp, 'chrome', 'DevToolsActivePort'), 'utf8').catch(() => null), 'Chrome')).split(/\r?\n/)[0];
  const pages = await (await fetch('http://127.0.0.1:' + port + '/json/list')).json();
  ws = new WebSocket(pages.find(page => page.type === 'page').webSocketDebuggerUrl);
  await once(ws, 'open');
  let seq = 0;
  const calls = new Map();
  function send(method, params = {}) {
    const id = ++seq;
    return new Promise((resolve, reject) => {
      calls.set(id, { resolve, reject });
      ws.send(JSON.stringify({ id, method, params }));
    });
  }
  ws.onmessage = ({ data }) => {
    const message = JSON.parse(data);
    const call = calls.get(message.id);
    if (!call) return;
    calls.delete(message.id);
    if (message.error) call.reject(Error('Chrome request failed'));
    else call.resolve(message.result);
  };
  const evaluate = async expression => (await send('Runtime.evaluate', { expression, returnByValue: true })).result?.value;
  const text = label => until(() => evaluate('document.body?.innerText.includes(' + JSON.stringify(label) + ')'), label);
  const shot = async label => {
    await wait(250);
    assert.equal(await evaluate('document.documentElement.scrollWidth <= innerWidth'), true);
    // Expand only for the full-page capture so the fixed bottom tabs stay
    // below the order. Measure layout at the original viewport first.
    const height = await evaluate('document.documentElement.scrollHeight');
    const width = await evaluate('innerWidth');
    const resize = h => send('Emulation.setDeviceMetricsOverride', { width, height: h, deviceScaleFactor: 1, mobile: width < 768 });
    if (height > 844) await resize(height);
    const image = await send('Page.captureScreenshot', { format: 'png' });
    if (height > 844) await resize(844);
    await writeFile(join(out, label + '.png'), Buffer.from(image.data, 'base64'));
  };
  await send('Network.enable');
  await send('Network.setCacheDisabled', { cacheDisabled: true });
  await send('Network.setBlockedURLs', { urls: ['https://*'] });
  await send('Page.enable');
  // No backend or device simulation. Supply selected customer UI snapshots and spy on submissions.
  function fixture() {
    const mode = new URLSearchParams(location.search).get('fixture');
    if (!mode) return;
    const paymentId = '01234567-0000-4000-8000-000000000001';
    const payment = { paymentId, walletTransactionId: '01234567-0000-4000-8000-000000000002',
      amount: '2500.00', currency: 'LKR', method: 'WALLET', paidAt: '2026-12-23T06:00:00Z' };
    const refund = { originalPaymentId: paymentId, reason: 'STAFF_REJECTED', destination: 'FITPOD_WALLET',
      status: 'CREDITED', amount: '2500.00', currency: 'LKR', creditedAt: '2026-12-23T06:10:00Z',
      refundId: '01234567-0000-4000-8000-000000000003', walletTransactionId: '01234567-0000-4000-8000-000000000004' };
    window.counts = { reads: 0, writes: 0 };
    window.testInputs = {
      async read(orderId) {
        const n = ++window.counts.reads;
        await new Promise(resolve => setTimeout(resolve, 320));
        const base = { orderId, currency: 'LKR', totalAmount: mode === 'changed' && n > 1 ? 3000 : 2500,
          paymentMethod: 'wallet', paymentVersion: '01234567-0000-4000-8000-000000000005',
          orderStatus: 'pending', canPayWallet: true, paymentStatus: 'UNPAID', extra: 'EXCLUDED_FIELD' };
        if (['credited','rejected','pending'].includes(mode)) return { success: true, data: {
          ...base, orderStatus: 'rejected', canPayWallet: false, payment,
          paymentStatus: mode === 'credited' ? 'REFUNDED' : mode === 'pending' ? 'REFUND_PENDING' : 'PAID',
          refund: mode === 'credited' ? refund : mode === 'pending' ? { originalPaymentId: paymentId,
            destination: 'FITPOD_WALLET', reason: 'STAFF_REJECTED', status: 'PENDING' } : null } };
        if (mode === 'confirmed' || (mode === 'paid' && n >= 3)) return { success: true, data: {
          ...base, canPayWallet: false, paymentStatus: 'PAID', payment } };
        return { success: true, data: base };
      },
      async readBalance() {
        return { success: true, data: { currency: 'LKR', balance: mode === 'short' ? 1000 : mode === 'balance' ? null : 4000 } };
      },
      async submit(_id, payload) {
        window.counts.writes++;
        window.validIntent = Boolean(payload.idempotencyKey && payload.paymentVersion && !('amount' in payload));
        if (mode === 'paid') throw Error('Mocked transport interruption');
        return { paymentStatus: 'PAID' };
      },
    };
  }
  await send('Page.addScriptToEvaluateOnNewDocument', { source: `

    if (location.protocol === 'http:') {
      (${fixture.toString()})();
      if (location.pathname.includes('/payment')) {
        const report = window.layoutReport = { frames: 0, overflow: 0, wrong: 0, shifts: [] };
        new PerformanceObserver(list => {
          for (const entry of list.getEntries()) report.shifts.push({
            score: entry.value, input: entry.hadRecentInput, ms: entry.startTime,
          });
        }).observe({ type: 'layout-shift', buffered: true });
        function sample() {
          const shell = document.querySelector('.customer-shell');
          if (shell && location.pathname.includes('/payment')) {
            report.frames++;
            const phone = innerWidth < 768;
            if (shell.classList.contains('cp-phone') !== phone ||
              !document.querySelector('meta[name=viewport]').content.includes('viewport-fit=cover') ||
              !document.querySelector('meta[name=viewport]').content.includes('interactive-widget=resizes-content') ||
              (phone && document.querySelector('.cp-bar, .cp-wide')) ||
              !document.documentElement.hasAttribute('data-customer')) report.wrong++;
            if (document.documentElement.scrollWidth > innerWidth) report.overflow++;
          }
          requestAnimationFrame(sample);
        }
        requestAnimationFrame(sample);
      }

    }` });
  const click = selector => evaluate('document.querySelector(' + JSON.stringify(selector) + ').click()');
  const open = async (mode, expected, suffix = '') => {
    await send('Page.navigate', { url: 'about:blank' });
    await wait(80);
    await send('Page.navigate', { url: origin + path + suffix + '?status=paid&amount=1' + (mode ? '&fixture=' + mode : '') });
    await text(expected);
    assert.equal(await evaluate("document.body.innerText.includes('EXCLUDED_FIELD')"), false);
  };
  const confirm = async () => {
    await click('.pay-funds button');
    await text('Confirm payment');
    await evaluate("const pay = document.querySelector('dialog button'); pay.click(); pay.click()");
  };
  console.log('MOCKED customer UI screenshots', out);
  for (const width of [320, 360, 390, 430, 768, 1024, 1440]) {
    await send('Emulation.setDeviceMetricsOverride', { width, height: 844, deviceScaleFactor: 1, mobile: width < 768 });
    for (const [mode, expected, suffix] of [
      ['', 'Café payment is not available yet'], ['short', 'Add Money'],
      ['confirmed', 'Wallet payment confirmed', '/confirmation'],
      ['ready', 'Pay Rs.'], ['credited', 'Credited to FitPod Wallet', '/receipt'],
    ]) {
      await open(mode, expected, suffix);
      await wait(600);
      const report = await evaluate('window.layoutReport');
      const label = (mode || 'disabled') + '-' + width;
      const score = cls(report.shifts);
      console.log(label, 'CLS', score.toFixed(6), 'wrong', report.wrong, 'overflow', report.overflow);
      assert.ok(report.frames && score <= 0.1 && !report.wrong && !report.overflow);
      await shot(label);
      if (!mode) assert.equal(await evaluate("document.querySelectorAll('.cafe-pay button').length"), 0);
      if (mode === 'short') {
        await text('1,500.00');
        assert.equal(await evaluate("document.querySelector('.pay-funds a').getAttribute('href')"), '/wallet?cafeOrderId=' + id);
      }
      if (mode === 'ready') {
        assert.equal(await evaluate('counts.reads === 1 && counts.writes === 0'), true);
        await click('.pay-funds button');
        await text('Confirm payment');
        await shot('review-' + width);
      }
    }
  }
  await open('', 'Café payment is not available yet', '/receipt');
  await open('short', 'Add Money');
  const original = await evaluate("new URL(document.querySelector('.pay-funds a').href).searchParams.get('cafeOrderId')");
  assert.equal(original, id);
  // Re-enter checkout with new Wallet evidence. No Wallet or PayHere flow is mounted here.
  await open('ready', 'Pay Rs.');
  assert.equal(await evaluate('counts.reads === 1 && counts.writes === 0'), true);
  await text('4,000.00');
  await open('balance', 'Wallet balance unavailable');
  assert.equal(await evaluate("document.querySelector('.pay-funds dd').textContent"), 'Unavailable');
  await open('rejected', 'Refund status unavailable.', '/receipt');
  await open('pending', 'Wallet refund processing', '/receipt');
  await open('ready', 'Payment has not been confirmed.', '/confirmation');
  await open('changed', 'Pay Rs.');
  await confirm();
  await text('3,000.00');
  assert.equal(await evaluate('counts.writes'), 0);
  await open('paid', 'Pay Rs.');
  await confirm();
  await text('Payment confirmation');
  await text('Wallet payment confirmed');
  assert.equal(await evaluate('counts.writes === 1 && counts.reads >= 4 && validIntent'), true);
  await click('.pay-funds a');
  await text('Print / Save as PDF');
  await send('Emulation.setEmulatedMedia', { media: 'print' });
  assert.equal(await evaluate("document.querySelector('.cafe-print .pay-funds').offsetWidth > 0 && !document.querySelector('.cafe-print button').offsetWidth"), true);
  await send('Emulation.setEmulatedMedia', { media: 'screen' });
  await open('uncertain', 'Pay Rs.');
  await confirm();
  await text('Payment outcome unresolved');
  assert.equal(await evaluate('counts.writes'), 1);
  await open('uncertain', 'Payment outcome unresolved');
  assert.equal(await evaluate('counts.writes'), 0);
  assert.equal(requests, 0);
  console.log('MOCKED UI checks passed. Zero API requests.');
} finally {
  ws?.close();
  browser.kill();
  await app.close();
  await rm(temp, { recursive: true, force: true, maxRetries: 15, retryDelay: 200 });
}
