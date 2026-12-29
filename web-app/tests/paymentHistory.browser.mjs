import { profileResponse, sessionMarker } from './fixtures/customerSession.mjs';
// Exercise registered production routes with a synthetic customer and mocked API.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { preview } from 'vite';

const id = '11223344-aaaa-4444-9999-123456789abc';
const date = '2026-12-21T08:25:00Z';
const payment = { id: 'debit', type: 'debit', amount: 2500, bookingId: id, status: 'success',
  createdAt: date, referenceId: 'BK-' + id, ignored: 'EXCLUDED_FIELD' };
const rows = [
  payment,
  { ...payment, id: 'refund', type: 'credit', title: 'Booking cancellation refund', bookingId: null, referenceId: id },
  { ...payment, id: 'card-pending', status: 'pending', referenceId: 'BK-261221-ABCDEF' },
  { ...payment, id: 'unrelated', bookingId: null, amount: 99999 },
  { ...payment, id: 'credit', type: 'credit', bookingId: null, title: 'Wallet top-up', referenceId: 'WB-261221-ABCDEF' },
  { ...payment, id: 'other', type: 'credit', bookingId: null, title: 'Wallet top-up', referenceId: null, amount: 99999 },
];
const temp = await mkdtemp(join(tmpdir(), 'fitpod-history-test-'));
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


let mode = 'ready';
const app = await preview({
  configFile: false, envDir: false,
  preview: { host: '127.0.0.1', port: 0 },
  plugins: [{ name: 'history-api', configurePreviewServer(server) {
    server.middlewares.use('/api', async (req, res) => {
      if (req.url.split('?')[0] === '/auth/profile') return profileResponse(req, res, 'test-customer');
      assert.equal(req.method, 'GET');
      const path = new URL(req.url, 'http://localhost');
      let data;
      if (path.pathname === '/wallet/transactions') {
        assert.equal(path.searchParams.get('limit'), '100');
        if (mode === 'timeout') return;
        if (mode === 'error') return res.writeHead(503).end();
        if (delay) await wait(delay);
        data = { transactions: mode === 'empty' ? [] : rows };
      } else if (path.pathname === '/bookings/' + id) {
        data = { id, booking_type: 'SOLO', is_organizer: true, status: 'CANCELLED',
          payment_status: 'COMPLETED', viewer_payment_status: 'SUCCESS', total_amount: 2500,
          payment_method: 'WALLET', transaction_id: payment.referenceId, payment_date: date,
          paid_refund: { id:'refund', destination:'FITPOD_WALLET', currency:'LKR', amount:2500, credited_at:date } };
      } else return res.writeHead(404).end();
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ success: true, data }));
    });
  } }],
});
const origin = 'http://127.0.0.1:' + app.httpServer.address().port;

const out = await mkdtemp(join(tmpdir(), 'fitpod-history-images-'));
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
    // below the history. Measure layout at the original viewport first.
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
      localStorage.setItem('fitpod_token', ${JSON.stringify(sessionMarker)});
      localStorage.setItem('fitpod_user', JSON.stringify({ id: 'test-customer', name: 'Test', userType: 'CUSTOMER' }));
      if (location.pathname.endsWith('/history')) {
        const report = window.layoutReport = { frames: 0, overflow: 0, wrong: 0, shifts: [] };
        new PerformanceObserver(list => {
          for (const entry of list.getEntries()) report.shifts.push({
            score: entry.value, input: entry.hadRecentInput, ms: entry.startTime,
          });
        }).observe({ type: 'layout-shift', buffered: true });
        function sample() {
          const shell = document.querySelector('.customer-shell');
          if (shell && location.pathname.endsWith('/history')) {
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
  const go = async (expected, query = '') => {
    await send('Page.navigate', { url: 'about:blank' });
    await wait(80);
    await send('Page.navigate', { url: origin + '/wallet/history' + query });
    await text(expected);
  };
  console.log('Screenshots', out);
  for (const width of [320, 360, 390, 430, 768, 1024, 1440]) {
    await send('Emulation.setDeviceMetricsOverride', { width, height: 844, deviceScaleFactor: 1, mobile: width < 768 });
    for (const topups of [false, true]) {
      delay = 650;
      await go('Loading payment history', topups ? '?view=topups' : '');
      await text(topups ? 'Wallet top-up' : 'Booking refund');
      await wait(650);
      const report = await evaluate('window.layoutReport');
      const score = cls(report.shifts);
      const label = (topups ? 'topups-' : 'bookings-') + width;
      console.log(label, 'CLS', score.toFixed(6), 'frames', report.frames, 'wrong', report.wrong, 'overflow', report.overflow);
      assert.ok(report.frames && score <= 0.1 && !report.wrong && !report.overflow);
      if (width >= 768) {
        assert.equal(await evaluate("document.querySelector('.cp-bar strong')?.textContent"), 'Wallet');
        assert.equal(await evaluate("document.querySelector('.cp-wide nav a[aria-current=page]')?.pathname"), '/wallet');
      }
      assert.equal(await evaluate("document.querySelectorAll('.ph-entry').length"), topups ? 1 : 3);
      await click('.ph-entry summary');
      await text(topups ? 'WB-261221-ABCDEF' : payment.referenceId);
      assert.equal(await evaluate("/99,999|EXCLUDED_FIELD/.test(document.body.innerText)"), false);
      await shot(label);
    }
    await click('.ph-switch a');
    await text('Booking refund');
    await evaluate(`const input = document.querySelector('.ph-page input');
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,'abcdef');
      input.dispatchEvent(new Event('input',{bubbles:true}));`);
    await text('1 record in this feed');
    await click('.ph-tools button');
    await text('3 records in this feed');
    await evaluate(`const statusField = document.querySelector('.ph-page select');
      statusField.value = 'pending';
      statusField.dispatchEvent(new Event('change',{bubbles:true}));`);
    await text('1 record in this feed');
    await click('.ph-entry summary');
    assert.equal(await evaluate("document.querySelector('.ph-links a[href$=receipt]') === null"), true);
    await click('.ph-tools button');
    await text('3 records in this feed');
    await evaluate(`const start = document.querySelector('.ph-page input[type=date]');
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(start,'2027-01-01');
      start.dispatchEvent(new Event('input',{bubbles:true}));`);
    await text('No matching records');
    await click('.ph-tools button');
    await text('3 records in this feed');
    await click('.ph-entry summary');
    await click('.ph-links a:last-child');
    await text('Credited to FitPod Wallet');
  }
  delay = 0;
  mode = 'empty';
  await go('No identifiable');
  mode = 'error';
  await go('Payment history is unavailable');
  mode = 'timeout';
  await click('.ph-message button');
  await text('History request timed out');
  mode = 'ready';
  await click('.ph-message button');
  await text('Booking refund');
  console.log('Recovery passed');
} finally {
  ws?.close();
  browser.kill();
  await app.close();
  await rm(temp, { recursive: true, force: true, maxRetries: 15, retryDelay: 200 });
}
