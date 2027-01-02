import { profileResponse, sessionMarker } from './fixtures/customerSession.mjs';
// Run after npm run build against the published application routes. No requests to a real backend or payment gateway.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { preview } from 'vite';


const id = '11223344-aaaa-4444-9999-123456789abc';
const route = '/customer/bookings/' + id;
const orderId = 'WB-261221-123456';
const temp = await mkdtemp(join(tmpdir(), 'fitpod-payment-test-'));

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

let delay = 0, cards = 0, cardStatus = 'PENDING';
const cardOrder = 'BW-261227-ABCDEF';
let balance = 3000, mode = 'ready', amount = 2000, posts = 0, details = 0, unexpected = 0;
const app = await preview({
  configFile: false, envDir: false, preview: { host: '127.0.0.1', port: 0 },
  plugins: [{ name: 'checkout-fixtures', configurePreviewServer(server) {
    server.middlewares.use('/api', async (req, res) => {
      if (req.url.split('?')[0] === '/auth/profile') return profileResponse(req, res, 'customer');
      const path = req.url.split('?')[0];
      const booking = {
        id, booking_type: 'SOLO', is_organizer: mode !== 'denied', pod_name: 'Colombo Central',
        status: mode === 'paid' ? 'CONFIRMED' : 'PENDING',
        payment_status: mode === 'paid' ? 'COMPLETED' : 'PENDING',
        total_amount: amount, access_passcode: 'EXCLUDED_TEST_VALUE',
        start_time: '2026-12-22T12:00:00Z', end_time: '2026-12-22T13:00:00Z',
        server_now: '2026-12-21T10:00:00Z',
        hold_expires_at: mode === 'expired' ? '2026-12-21T09:59:00Z' : '2026-12-21T10:05:00Z',
      };
      let data;
      if (path === '/chatbot/settings' && req.method === 'GET') data = { enabled: false };
      else if (path === '/bookings/' + id + '/payhere' && req.method === 'POST') {
        cards++;
        let body = '';
        for await (const chunk of req) body += chunk;
        assert.equal(JSON.parse(body).channel, 'web');
        data = { bookingId:id, orderId:cardOrder, merchantId:'fixture', amount:'2000.00', sandbox:true,
          items:'Session', currency:'LKR', hash:'fixture', notifyUrl:'https://example.invalid/notify',
          email:'fixture@example.invalid', phone:'0000000000', firstName:'Test', lastName:'Customer',
          address:'Test', city:'Colombo', country:'Sri Lanka' };
      } else if (path === '/bookings/' + id + '/payhere-status') {
        data = { bookingId:id, orderId:cardOrder, status:cardStatus,
          bookingPaymentStatus:booking.payment_status, bookingStatus:booking.status };
      } else if (path === '/bookings/' + id && req.method === 'GET') {
        details++;
        if (delay) await wait(delay);
        if (mode === 'offline') return res.writeHead(503).end();
        data = booking;
      } else if (path === '/bookings/my') data = { bookings: [{ ...booking, payhere_order_id: mode === 'pending' ? 'order' : null }] };
      else if (path === '/pods' || path === '/bookings/durations') data = [];
      else if (path === '/wallet') data = { currency: 'LKR', balance };
      else if (path === '/wallet/transactions') data = { transactions: [] };
      else if (path === '/wallet/topups') data = { orderId, amount: '2000.00', sandbox: true, currency: 'LKR',
        hash: 'fixture', merchantId: 'fixture', notifyUrl: 'https://example.invalid/notify',
        checkoutUrl: 'https://sandbox.payhere.lk/pay/checkout' };
      else if (path === '/wallet/topups/' + orderId) {
        balance = 2500;
        data = { orderId, status: 'paid', amount: 2000, newBalance: balance,
          creditConfirmed: true, verification: 'credited', transactionId: 'synthetic-topup-credit' };
      } else if (path === '/bookings/' + id + '/pay-wallet' && req.method === 'POST') {
        posts++;
        assert.equal(Number(req.headers['content-length'] || 0), 0);
        await wait(250);
        if (mode === 'interrupted') {
          mode = 'offline';
          return res.writeHead(504).end();
        }
        const lost = mode === 'lost';
        mode = 'paid';
        if (lost) return res.writeHead(504).end();
        data = { status: 'COMPLETED', passcode: 'EXCLUDED_TEST_VALUE' };
      } else {
        console.log('Unexpected mock route',req.method,path);
        unexpected++;
        return res.writeHead(404).end();
      }
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ success: true, data }));
    });
  } }],
});
const origin = 'http://127.0.0.1:' + app.httpServer.address().port;
const url = origin + route + '/payment';
const out = await mkdtemp(join(tmpdir(), 'fitpod-payment-images-'));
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
  const click = label => until(() => evaluate(`(() => {
    const button = [...document.querySelectorAll('button,a')].find(b => b.textContent.trim() === '${label}' && !b.disabled);
    if (button) { button.click(); return true; }
  })()`), label);
  const shot = async label => {
    await wait(250);
    assert.equal(await evaluate('document.documentElement.scrollWidth <= innerWidth'), true);
    const image = await send('Page.captureScreenshot', { format: 'png' });
    await writeFile(join(out, label + '.png'), Buffer.from(image.data, 'base64'));
  };
  await send('Network.enable');
  await send('Network.setCacheDisabled', { cacheDisabled: true });
  await send('Network.setBlockedURLs', { urls: ['https://*'] });
  await send('Page.enable');
  await send('Page.addScriptToEvaluateOnNewDocument', { source: `

    if (location.protocol === 'http:') {
      if (location.pathname.endsWith('/payment')) {
        const report = window.layoutReport = { frames: 0, overflow: 0, wrong: 0, shifts: [] };
        new PerformanceObserver(list => {
          for (const entry of list.getEntries()) report.shifts.push({
            score: entry.value, input: entry.hadRecentInput, ms: entry.startTime,
          });
        }).observe({ type: 'layout-shift', buffered: true });
        function sample() {
          const shell = document.querySelector('.customer-shell');
          if (shell && location.pathname.endsWith('/payment')) {
            report.frames++;
            const phone = innerWidth < 768;
            if (shell.classList.contains('cp-phone') !== phone ||
              Boolean(document.querySelector('.booking-pay.pay-phone')) !== phone ||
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
      HTMLFormElement.prototype.submit = function () {
        window.urls = [this.elements.return_url.value, this.elements.cancel_url.value];
      };
    }` });
  async function navigate() {
    await send('Page.navigate', { url: 'about:blank' });
    await wait(120);
    await send('Page.navigate', { url: url + '?amount=1&next=https://example.invalid' });
    await text('Booking payment');
  }
  const review = async () => {
    await click('Pay Rs. 2,000.00');
    await text('Confirm payment');
  };
  const submit = () => evaluate(`(() => {
    const b = document.querySelector('dialog button');
    b.click(); b.click();
  })()`);

  for (const width of [320, 360, 390, 430, 768, 1024, 1440]) {
    await send('Emulation.setDeviceMetricsOverride', { width, height: 844, deviceScaleFactor: 1, mobile: width < 768 });
    for (const latency of [0, 650]) {
      delay = latency;
      await navigate();
      await text('Pay Rs. 2,000.00');
      await wait(1100);
      const report = await evaluate('window.layoutReport');
      const score = cls(report.shifts);
      console.log(width, latency, 'CLS', score.toFixed(6), 'frames', report.frames, 'wrong', report.wrong, 'overflow', report.overflow);
      if (!report.frames || score > 0.1) process.exitCode = 1;
      assert.equal(report.wrong + report.overflow, 0);
    }
    delay = 0;
    await shot('ready-' + width);
    await evaluate("document.querySelectorAll('.pay-methods button')[1].click()");
    await text('Confirm and Pay');
    await shot('card-' + width);
    await evaluate("document.querySelectorAll('.pay-methods button')[0].click()");
    await review();
    await shot('review-' + width);
    await click('Go back');
    balance = 500;
    await click('Check status again');
    await text('Insufficient Wallet balance');
    await text('1,500.00');
    await shot('short-' + width);
    balance = 3000;
  }
  await click('Add Money');
  await text('Return to booking payment');
  await click('Continue to review');
  await click('Confirm payment');
  const redirects = await until(() => evaluate('window.urls'), 'Gateway handoff');
  for (const href of redirects) {
    const dest = new URL(href);
    assert.equal(dest.origin, origin);
    assert.equal(dest.pathname, '/wallet');
    assert.equal(dest.searchParams.get('bookingId'), id);
    assert.equal(dest.searchParams.has('next'), false);
  }
  await send('Page.navigate', { url: redirects[0] });
  await text('Wallet topped up');
  await click('Return to booking payment');
  await text('Pay Rs. 2,000.00');
  await text('2,500.00');
  assert.equal(await evaluate('location.pathname'), route + '/payment');
  assert.equal(posts, 0);
  await shot('funded');
  mode = 'expired';
  await send('Page.navigate', { url: redirects[0] });
  await text('Wallet topped up');
  await click('Return to booking payment');
  await text('Reservation expired');
  await shot('expired');
  assert.equal(posts, 0);
  for (const [scenario, expected] of [['denied','Booking unavailable'], ['pending','Payment status is unresolved'],
    ['paid','already paid'], ['ready','Wallet balance unavailable']]) {
    mode = scenario;
    balance = null;
    await navigate();
    await text(expected);
    assert.equal(await evaluate("document.querySelector('.booking-pay').innerText.includes('Rs. 0.00')"), false);
    await shot(scenario);
  }
  balance = 3000;
  await navigate();
  await review();
  amount = 2200;
  await submit();
  await text('Pay Rs. 2,200.00');
  assert.equal(posts, 0);
  amount = 2000;
  await navigate();
  await review();
  balance = 500;
  await submit();
  await text('Insufficient Wallet balance');
  assert.equal(posts, 0);
  mode = 'interrupted';
  balance = 3000;
  await navigate();
  await review();
  const before = details;
  await submit();
  await text('Payment could not be verified');
  assert.equal(posts, 1);
  assert.ok(details >= before + 2);
  assert.equal(await evaluate("document.querySelector('.booking-pay').innerText.includes('Pay Rs.')"), false);
  await shot('unresolved');
  mode = 'lost';
  await click('Check status again');
  await review();
  await submit();
  await text('The pod is yours.');
  assert.equal(posts, 2);
  mode = 'ready';
  await navigate();
  await review();
  await submit();
  await text('The pod is yours.');
  assert.equal(posts, 3);
  assert.equal(await evaluate('location.pathname'), route + '/success');
  assert.equal(await evaluate("JSON.stringify([history.state, localStorage, sessionStorage, document.body.innerText]).includes('EXCLUDED_TEST_VALUE')"), false);
  mode = 'ready';
  await send('Page.navigate', { url: origin + route + '/success' });
  await text('Reservation unpaid');
  const direct = await evaluate(`Boolean(document.querySelector('a[href$="/payment"]'))`);
  assert.equal(direct, true);
  await evaluate(`document.querySelector('nav a[href="/customer/booking/new"]').click()`);
  await click('Continue to payment');
  await text('Pay Rs. 2,000.00');
  assert.equal(await evaluate('location.pathname'), route + '/payment');
  await review();
  await submit();
  await text('The pod is yours.');
  assert.equal(await evaluate('location.pathname'), route + '/success');
  assert.equal(posts, 4);
  mode = 'ready';
  balance = 500;
  for (const outcome of ['FAILED', 'SUCCESS']) {
    cardStatus = 'PENDING';
    await navigate();
    await text('Insufficient Wallet balance');
    await evaluate("document.querySelectorAll('.pay-methods button')[1].click()");
    await click('Confirm and Pay Rs. 2,000.00');
    await text('Confirm PayHere payment');
    await submit();
    const back = await until(() => evaluate('window.urls'), 'Card form');
    assert.deepEqual(back, [url, url]);
    await send('Page.navigate', { url: back[0] + '?status=success' });
    await text('Payment status is unresolved');
    assert.equal(await evaluate('location.pathname'), route + '/payment');
    cardStatus = outcome;
    if (outcome === 'SUCCESS') mode = 'paid';
    await click('Check status again');
    if (outcome === 'FAILED') await text('failed or cancelled');
    else await until(() => evaluate("location.pathname.endsWith('/success')"), 'Verified settlement');
  }
  assert.equal(cards, 2);
  assert.equal(unexpected, 0);
  console.log('Individual Wallet checkout lifecycle completed. Screenshots', out);
} finally {
  ws?.close();
  browser.kill();
  await app.close();
  await rm(temp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
