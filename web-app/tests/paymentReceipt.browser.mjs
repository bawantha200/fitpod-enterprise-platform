import { profileResponse, sessionMarker } from './fixtures/customerSession.mjs';
// Standalone Chrome fixture. Use the real production route once registration is approved.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { build, preview } from 'vite';


const id = '11223344-aaaa-4444-9999-123456789abc';
const route = '/customer/bookings/' + id;

const temp = await mkdtemp(join(tmpdir(), 'fitpod-receipt-test-'));
const outDir = join(temp, 'dist');
const standalone = process.argv.includes('--standalone');
if (standalone) {
  await build({
    envDir: false, logLevel: 'error', build: { outDir },
    plugins: [{
      name: 'receipt-only-fixture', enforce: 'pre',
      transform(code, file) {
        if (!file.endsWith('/src/main.jsx')) return;
        return `
          import { StrictMode } from 'react';
          import { createRoot } from 'react-dom/client';
          import { BrowserRouter, Routes, Route } from 'react-router-dom';
          import './index.css';
          import CustomerLayout from './customer/layout/CustomerLayout';
          import PaymentReceipt from './customer/features/payment/views/PaymentReceipt';
          createRoot(document.getElementById('root')).render(<StrictMode><BrowserRouter>
            <Routes><Route element={<CustomerLayout/>}>
              <Route path="/customer/bookings/:bookingId/receipt" element={<PaymentReceipt/>}/>
            </Route></Routes>
          </BrowserRouter></StrictMode>);
        `;
      },
      transformIndexHtml(html) { return html.replace('success|group|payment)', 'success|group|payment|receipt)'); },
    }],
  });
}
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

let delay = 0;

let mode = 'solo';
const app = await preview({
  configFile: false, envDir: false, build: standalone ? { outDir } : {},
  preview: { host: '127.0.0.1', port: 0 },
  plugins: [{ name: 'receipt-api', configurePreviewServer(server) {
    server.middlewares.use('/api', async (req, res) => {
      if (req.url.split('?')[0] === '/auth/profile') return profileResponse(req, res, 'customer');
      assert.equal(req.method, 'GET');
      const path = req.url.split('?')[0];
      const group = mode === 'group';
      const card = mode === 'cancel-card-pending' || mode === 'cancel-card-processed';
      const reference = group ? 'GB-' + id + '-11223344-aaaa-4444-9999-123456789def' : 'BK-' + id;
      const date = '2026-12-21T08:25:00Z';
      let data;
      if (path === '/bookings/' + id) {
        if (delay) await wait(delay);
        if (mode === 'denied') return res.writeHead(403).end();
        data = {
          id, booking_type: group ? 'SHARED' : 'SOLO', is_organizer: !group, pod_name: 'Colombo Central',
          status: mode.startsWith('cancel') ? 'CANCELLED' : 'CONFIRMED', payment_status: 'COMPLETED',
          viewer_payment_status: 'SUCCESS', payment_method: card ? 'PAYHERE' : 'WALLET', transaction_id: reference,
          payment_date: mode === 'missing' ? null : date, total_amount: group ? '98765.00' : '2500.00',
          viewer_share: group ? '700.50' : null, access_passcode: 'EXCLUDED_TEST_VALUE',
          participants: [{ name: 'EXCLUDED_PARTICIPANT' }],
          start_time: '2026-12-22T12:00:00Z', end_time: '2026-12-22T13:00:00Z',
          paid_refund: mode === 'cancel-refund' ? { id: 'refund-42', credited_at: date,
            amount: '2500.00', currency: 'LKR', destination: 'FITPOD_WALLET' } : card ? {
            id: 'card-refund-fixture', amount: '2500.00', currency: 'LKR', destination: 'ORIGINAL_PAYMENT_METHOD',
            status: mode === 'cancel-card-pending' ? 'REFUND_PENDING' : 'REFUND_PROCESSED',
            refunded_at: mode === 'cancel-card-processed' ? date : null,
          } : null,
        };
      } else if (path === '/wallet/transactions') {
        assert.equal(new URL(req.url, 'http://localhost').searchParams.get('limit'), '100');
        data = { transactions: mode === 'absent' ? [] : [{
          id: card ? 'card-ledger' : 'ledger', type: card ? 'card' : 'debit', bookingId: id, status: 'success', createdAt: date,
          referenceId: mode === 'conflict' ? 'different' : reference, amount: group ? 700.50 : 2500,
          balanceAfter: 98765,
        }] };
      } else return res.writeHead(404).end();
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ success: true, data }));
    });
  } }],
});
const origin = 'http://127.0.0.1:' + app.httpServer.address().port;
const url = origin + route + '/receipt';
const out = await mkdtemp(join(tmpdir(), 'fitpod-receipt-images-'));
const browser = spawn(process.env.FITPOD_CHROME_BINARY, ['--headless=new', '--disable-background-networking',
  '--no-first-run', '--remote-debugging-port=0', '--user-data-dir=' + join(temp, 'chrome'), 'about:blank'],
{ windowsHide: true, stdio: 'ignore' });
let ws;
async function until(fn, label) {
  for (let i = 0; i < 150; i++) {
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
    // below the receipt. Measure layout at the original viewport first.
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
  await send('Page.addScriptToEvaluateOnNewDocument', { source: `

    if (location.protocol === 'http:') {
      if (location.pathname.endsWith('/receipt')) {
        const report = window.layoutReport = { frames: 0, overflow: 0, wrong: 0, shifts: [] };
        new PerformanceObserver(list => {
          for (const entry of list.getEntries()) report.shifts.push({
            score: entry.value, input: entry.hadRecentInput, ms: entry.startTime,
          });
        }).observe({ type: 'layout-shift', buffered: true });
        function sample() {
          const shell = document.querySelector('.customer-shell');
          if (shell && location.pathname.endsWith('/receipt')) {
            report.frames++;
            const phone = innerWidth < 768;
            if (shell.classList.contains('cp-phone') !== phone ||
              Boolean(document.querySelector('.payment-receipt.pr-phone')) !== phone ||
              (phone && document.querySelector('.cp-bar, .cp-wide')) ||
              !document.documentElement.hasAttribute('data-customer')) report.wrong++;
            if (document.documentElement.scrollWidth > innerWidth) report.overflow++;
          }
          requestAnimationFrame(sample);
        }
        requestAnimationFrame(sample);
      }
      localStorage.setItem('fitpod_token', ${JSON.stringify(sessionMarker)});
      localStorage.setItem('fitpod_user', JSON.stringify({id:'customer', name:'Fixture', userType:'CUSTOMER'}));

      window.print = () => { window.printRequested = true; };
    }` });
  async function navigate(expected) {
    await send('Page.navigate', { url: 'about:blank' });
    await wait(100);
    await send('Page.navigate', { url: url + '?amount=1&status=paid' });
    await text(expected);
    assert.equal(await evaluate("['EXCLUDED_TEST_VALUE','EXCLUDED_PARTICIPANT','98,765'].some(s => document.body.innerText.includes(s))"), false);
  }
  console.log('Fixture screenshots:', out);
  for (const width of [320, 360, 390, 430, 768, 1024, 1440]) {
    await send('Emulation.setDeviceMetricsOverride', { width, height: 844, deviceScaleFactor: 1, mobile: width < 768 });
    mode = 'solo';
    for (delay of [0, 650]) {
      await navigate('2,500.00');
      await wait(1100);
      const report = await evaluate('window.layoutReport');
      const score = cls(report.shifts);
      console.log(width, delay, 'CLS', score.toFixed(6), 'frames', report.frames, 'wrong', report.wrong, 'overflow', report.overflow);
      if (!report.frames || score > 0.1 || report.wrong || report.overflow) process.exitCode = 1;
    }
    delay = 0;
    await shot('receipt-' + width);
    if ([390, 768, 1440].includes(width)) {
      for (const [scenario, expected] of [['group','700.50'], ['cancel','Refund information'],
        ['cancel-refund','refund-42'], ['cancel-card-pending','REFUND PENDING'],
        ['cancel-card-processed','REFUND PROCESSED'], ['missing','Not available'], ['denied','Receipt unavailable'],
        ['absent','Receipt unavailable'], ['conflict','Receipt unavailable']]) {
        mode = scenario;
        await navigate(expected);
        assert.equal(await evaluate("Boolean(document.querySelector('.pr-print'))"), expected !== 'Receipt unavailable');
        if (mode === 'cancel') assert.equal(await evaluate("document.body.innerText.includes('Credited to')"), false);
        if (mode.startsWith('cancel-card')) {
          assert.equal(await evaluate("document.body.innerText.includes('Credited to FitPod Wallet')"), false);
          assert.equal(await evaluate("document.body.innerText.includes('Refund verified')"), mode === 'cancel-card-processed');
        }
        await shot(mode + '-' + width);
        if (mode === 'group' || mode === 'cancel-refund') {
          await evaluate("document.querySelector('.pr-print').click()");
          assert.equal(await evaluate('window.printRequested'), true);
          await send('Emulation.setEmulatedMedia', { media: 'print' });
          assert.equal(await evaluate("document.querySelector('.pr-print').offsetWidth"), 0);
          assert.equal(await evaluate("document.querySelector('nav').offsetWidth"), 0);
          assert.ok(await evaluate("document.querySelector('.pr-document').offsetWidth"));
          const pdf = await send('Page.printToPDF', { displayHeaderFooter: false });
          await writeFile(join(out, mode + '-' + width + '.pdf'), Buffer.from(pdf.data, 'base64'));
          await send('Emulation.setEmulatedMedia', { media: 'screen' });
        }
      }
    }
  }
  if (!standalone) {
    mode = 'solo';
    await send('Page.navigate', { url: origin + route + '/success' });
    await until(() => evaluate("!!document.querySelector('.bc-actions a[href$=receipt]')"), 'Receipt action');
    await evaluate("document.querySelector('.bc-actions a[href$=receipt]').click()");
    await text('2,500.00');
    assert.equal(await evaluate('location.pathname'), route + '/receipt');
  }
} finally {
  ws?.close();
  browser.kill();
  await app.close();
  await rm(temp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
