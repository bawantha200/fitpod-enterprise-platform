import { profileResponse, sessionMarker } from './fixtures/customerSession.mjs';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { preview } from 'vite';


import { id, route, records, groupRecords } from './fixtures/paymentIntegration.mjs';

const temp = await mkdtemp(join(tmpdir(), 'fitpod-integration-'));
let state, group, reads, writes;
const app = await preview({
  configFile: false, envDir: false, preview: { host: '127.0.0.1', port: 0 },
  plugins: [{ name: 'financial-integration-fixtures', configurePreviewServer(server) {
    server.middlewares.use('/api', async (req, res) => {
      if (req.url.split('?')[0] === '/auth/profile') return profileResponse(req, res, 'customer');
      const path = req.url.split('?')[0];
      const data = group ? groupRecords(state === 'settled') : records(state);
      const reply = body => {
        res.setHeader('Content-Type', 'application/json');
        res.setHeader('Cache-Control', 'no-store');
        res.end(JSON.stringify({ success: true, data: body }));
      };
      const booking = '/bookings/' + id;
      if (req.method !== 'GET') {
        writes.push(path);
        if (!group && req.method === 'POST' && state === 'held' && path === booking + '/pay-wallet') {
          state = 'paid';
          return reply({ status: 'COMPLETED' });
        }
        if (!group && req.method === 'POST' && state === 'paid' && path === booking + '/cancel-paid') {
          state = 'credited';
          return reply({ booking_id: id, status: 'CANCELLED', payment_status: 'COMPLETED',
            refund_processing: 'CREDITED', refund: records(state).booking.paid_refund });
        }
        return res.writeHead(409).end();
      }
      reads.push(path);
      if (path === booking) return reply(data.booking);
      if (path === '/bookings/my') return reply({ bookings: [data.booking] });
      if (path === '/wallet') return reply(data.wallet);
      if (path === '/wallet/transactions') return reply({ transactions: data.transactions });
      if (path === '/group-bookings/' + id && data.group) {
        const other = data.group.participants[1];
        other.wallet = { balance: 987654, transactions: ['EXCLUDED_OTHER_HISTORY'] };
        return reply(data.group);
      }
      if (['/group-bookings/invitations','/pods','/bookings/durations'].includes(path)) return reply([]);
      if (path === '/banners/active') return reply({ title: 'Fitness' });
      return res.writeHead(404).end();
    });
  } }],
});
const origin = 'http://127.0.0.1:' + app.httpServer.address().port;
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

  await send('Network.enable');
  await send('Network.setBlockedURLs', { urls: ['https://*'] });
  await send('Page.enable');
  await send('Page.addScriptToEvaluateOnNewDocument', { source: `
    if (location.protocol === 'http:') {
      localStorage.setItem('fitpod_token', ${JSON.stringify(sessionMarker)});
      localStorage.setItem('fitpod_user', JSON.stringify({id:'customer', name:'Fixture', userType:'CUSTOMER'}));
    }` });
  const has = (selector, value) => until(() => evaluate(
    'document.querySelector(' + JSON.stringify(selector) + ')?.innerText.toLowerCase().includes(' +
    JSON.stringify(value.toLowerCase()) + ')'), selector + ' missing ' + value);
  const open = async path => {
    await evaluate(`history.pushState({}, '', '${path}'); window.dispatchEvent(new PopStateEvent('popstate'))`);
    await until(() => evaluate('location.pathname') .then(current => current === path), path);
  };
  const resume = () => evaluate("document.dispatchEvent(new Event('visibilitychange'))");
  const absent = async term => assert.equal(await evaluate(
    'document.body.innerText.includes(' + JSON.stringify(term) + ')'), false, term);
  const privateCheck = async () => {
    for (const value of ['987654', '987,654', 'EXCLUDED_OTHER_HISTORY']) await absent(value);
    assert.equal(await evaluate("Boolean(document.querySelector('a[href$=payment]'))"), false);
    assert.equal(await evaluate("[...document.querySelectorAll('button')].some(b=>/settle|pay now|checkout/i.test(b.textContent))"), false);
  };
  const history = async (amount, title) => {
    await open('/wallet');
    await has('.portal-wallet', amount);
    await click('Transaction history');
    await has('.portal-wallet article', title);
    await evaluate("document.querySelector('.portal-wallet article button').click()");
    await has('.portal-wallet article dl', amount);
  };
  for (const width of [390, 1440]) {
    state = 'held';
    group = false;
    writes = [];
    reads = [];
    await send('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: width < 768 });
    await send('Page.navigate', { url: origin + '/customer/home' });
    await has('.cp-money', '5,000.00');
    await has('#bookings', 'No upcoming');
    await open(route + '/payment');
    await click('Pay Rs. 2,000.00');
    await click('Confirm payment');
    await text('The pod is yours.');
    await has('.bc-session', '2,000');
    assert.equal(await evaluate('location.pathname'), route + '/success');
    await click('Return Home');
    await has('.cp-money', '3,000.00');
    await has('#bookings', 'Colombo Central');
    await open('/customer/bookings');
    await has('.bk-card', 'Confirmed');
    await has('.bk-card', 'Paid');
    await evaluate("document.querySelector('.bk-card').click()");
    await has('.bk-details', 'BK-' + id);
    await has('.bk-details', 'Paid');
    await absent('Refund completed');
    await history('3,000.00', 'Pod booking');
    await has('.portal-wallet article dl', 'BK-' + id);
    await absent('Booking cancellation refund');
    await open(route + '/receipt');
    await has('.pr-document', '2,000.00');
    await absent('Credited to FitPod Wallet');
    console.log(width, 'payment, confirmation, Home, history, details, Wallet and receipt passed');
    await open(route);
    await click('Cancel Booking');
    await text('Expected refund');
    await absent('Refund completed');
    await click('Confirm Cancellation');
    await text('Refund completed');
    await has('.bk-details', 'refund-fixture');
    await history('5,000.00', 'Booking cancellation refund');
    await has('.portal-wallet article dl', 'credit-fixture');
    await has('.portal-wallet article dl', id);
    await has('.portal-wallet article', '2,000.00');
    assert.equal(await evaluate("document.querySelectorAll('.portal-wallet article').length"), 2);
    await open(route + '/receipt');
    await has('.pr-cancelled', 'refund-fixture');
    await has('.pr-cancelled', '2,000.00');
    await open('/customer/home');
    await has('.cp-money', '5,000.00');
    await has('#bookings', 'No upcoming');
    assert.deepEqual(writes, ['/bookings/' + id + '/pay-wallet', '/bookings/' + id + '/cancel-paid']);
    console.log(width, 'paid cancellation and confirmed credit passed');

    // Another tab completes the booking and then receives a credit.
    state = 'paid';
    await resume();
    await has('.cp-money', '3,000.00');
    await has('#bookings', 'Colombo Central');
    await open('/wallet');
    await has('.portal-wallet', '3,000.00');
    state = 'credited';
    await resume();
    await has('.portal-wallet', '5,000.00');
    await has('.portal-wallet article', 'Booking cancellation refund');
    console.log(width, 'Home and Wallet resume passed');

    group = true;
    state = 'processing';
    writes = [];
    reads = [];
    await open(route + '/group');
    await text('Settlement pending');
    await absent('View confirmation');
    await privateCheck();
    state = 'settled';
    await resume();
    await text('View confirmation');
    await privateCheck();
    await click('View confirmation');
    await text('Your group is booked.');
    await has('.bc-session', '750');
    await privateCheck();
    assert.equal(reads.includes('/wallet/transactions'), false);
    await click('View Receipt');
    await has('.pr-document', '750.00');
    await absent('1,250');
    await absent('2,000');
    await privateCheck();
    await history('4,250.00', 'Group booking');
    await has('.portal-wallet article', '750.00');
    await privateCheck();
    assert.deepEqual(writes, []);
    console.log(width, 'automatic group transition, viewer receipt, privacy and zero writes passed');
  }
} finally {
  ws?.close();
  browser.kill();
  await app.close();
  await rm(temp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
