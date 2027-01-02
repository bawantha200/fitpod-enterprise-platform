import { profileResponse, sessionMarker } from './fixtures/customerSession.mjs';
// Run after npm run build. No requests to a real backend or payment gateway.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { preview } from 'vite';

const orderId = 'WB-261221-AABBCC';
let creates = 0, reads = 0, mode = 'pending', lost = false;
const app = await preview({
  configFile: false, envDir: false, preview: { host: '127.0.0.1', port: 0 },
  plugins: [{ name: 'wallet-fixtures', configurePreviewServer(server) {
    server.middlewares.use('/api', async (req, res) => {
      if (req.url.split('?')[0] === '/auth/profile') return profileResponse(req, res, 'customer');
      const path = req.url.split('?')[0];
      let data;
      if (path === '/wallet') data = { balance: mode === 'paid' ? 2500 : 500 };
      else if (path === '/wallet/transactions') data = { transactions: [] };
      else if (path === '/wallet/topups' && req.method === 'POST') {
        creates++;
        let body = '';
        for await (const chunk of req) body += chunk;
        const { requestKey, ...checkout } = JSON.parse(body);
        assert.match(requestKey, /^[a-f0-9-]{36}$/i);
        assert.deepEqual(checkout, { amount: 2000, platform: 'web' });
        await wait(180);
        if (lost) return res.destroy();
        data = { orderId, amount: '2000.00', sandbox: true, currency: 'LKR', hash: 'fixture',
          merchantId: 'fixture', notifyUrl: 'https://example.invalid/notify',
          checkoutUrl: 'https://sandbox.payhere.lk/pay/checkout' };
      } else if (path === '/wallet/topups/' + orderId) {
        reads++;
        data = { orderId, creditConfirmed:mode==='paid', verification:'credited', transactionId:'ledger', status: mode, amount: 2000, newBalance: null };
      } else return res.writeHead(404).end();
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ success: true, data }));
    });
  } }],
});
const url = 'http://127.0.0.1:' + app.httpServer.address().port + '/wallet';
const temp = await mkdtemp(join(tmpdir(), 'fitpod-wallet-profile-'));
const out = await mkdtemp(join(tmpdir(), 'fitpod-wallet-images-'));
const browser = spawn(process.env.FITPOD_CHROME_BINARY, ['--headless=new', '--disable-background-networking',
  '--no-first-run', '--remote-debugging-port=0', '--user-data-dir=' + temp, 'about:blank'],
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
  const port = (await until(() => readFile(join(temp, 'DevToolsActivePort'), 'utf8').catch(() => null), 'Chrome')).split(/\r?\n/)[0];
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
    const button = [...document.querySelectorAll('button')].find(b => b.textContent.trim() === '${label}' && !b.disabled);
    if (button) { button.click(); return true; }
  })()`), label);
  const shot = async label => {
    await wait(250);
    assert.equal(await evaluate('document.documentElement.scrollWidth <= innerWidth'), true);
    const image = await send('Page.captureScreenshot', { format: 'png' });
    await writeFile(join(out, label + '.png'), Buffer.from(image.data, 'base64'));
  };
  await send('Network.enable');
  await send('Network.setBlockedURLs', { urls: ['https://*'] });
  await send('Page.enable');
  await send('Page.addScriptToEvaluateOnNewDocument', { source: `
    if (location.pathname === '/wallet') {
      localStorage.setItem('fitpod_token', ${JSON.stringify(sessionMarker)});
      localStorage.setItem('fitpod_user', JSON.stringify({id:'customer', name:'Fixture', userType:'CUSTOMER'}));
      const open = XMLHttpRequest.prototype.open;
      XMLHttpRequest.prototype.open = function(method, path, ...args) {
        if (method === 'POST' && path.endsWith('/wallet/topups')) {
          sessionStorage.creations = Number(sessionStorage.creations || 0) + 1;
        }
        return open.call(this, method, path, ...args);
      };
      HTMLFormElement.prototype.submit = function () { window.cafeReturn = ['return_url','cancel_url'].every(field => new URL(this.elements[field].value).searchParams.get('checkout') === 'cafe'); window.submits = (window.submits || 0) + 1; };
    }` });
  async function navigate(query = '') {
    await send('Page.navigate', { url: 'about:blank' });
    await wait(120);
    await send('Page.navigate', { url: url + query });
    await text('Your wallet');
  }
  const submitTwice = () => evaluate(`(() => {
    const confirm = [...document.querySelectorAll('button')].find(b => b.textContent.includes('Confirm payment'));
    if (confirm) { confirm.click(); confirm.click(); }
  })()`);
  for (const width of [320, 360, 390, 430, 768, 1024, 1440]) {
    await send('Emulation.setDeviceMetricsOverride', { width, height: 844, deviceScaleFactor: 1, mobile: width < 768 });
    await navigate('?checkout=cafe');
    if (width < 768) await click('Add Money');
    await text('Choose an amount');
    await shot('amount-' + width);
    if (width === 320) {
      await click('Custom Amount');
      await wait(80);
      assert.equal(await evaluate("document.activeElement.id"), 'wallet-topup-amount');
      assert.equal(await evaluate("document.querySelector('button[type=submit]').disabled"), true);
      await click('Rs. 2,000.00');
    }
    await click('Continue to review');
    await text('Confirm payment');
    await shot('review-' + width);
  }
  await submitTwice();
  await until(() => evaluate('window.submits === 1'), 'Gateway launch');
  assert.equal(creates, 1);
  assert.equal(await evaluate('window.cafeReturn'),true);
  await send('Page.reload');
  await until(() => reads > 0, 'Resume known order');
  await text('Checking your top-up');
  await shot('pending');
  mode = 'paid';
  await text('Wallet topped up');
  await text('2,500');
  await text('Return to Cafe checkout');
  await shot('verified');
  mode = 'pending';
  await navigate('?payment=cancel&order_id=' + orderId);
  await text('Checking your top-up');
  assert.equal(await evaluate("document.body.innerText.includes('confirmed cancellation')"), false);
  mode = 'failed';
  await text('FitPod reports that this top-up failed.');
  await navigate('?payment=return&order_id=' + orderId);
  await text('FitPod reports that this top-up failed.');
  await shot('failed');
  mode = 'paid';
  await navigate('?payment=cancel&order_id=' + orderId);
  await text('Wallet topped up');
  mode = 'cancelled';
  await navigate('?payment=cancel&order_id=' + orderId);
  await text('FitPod confirmed cancellation');
  await shot('cancelled');
  assert.equal(creates, 1);
  lost = true;
  await click('Continue to review');
  await text('Confirm payment');
  await submitTwice();
  await text('Top-up unresolved');
  // A reused HTTP connection may be replayed below XHR when the server drops it.
  // Check both the app submission count and the lack of any new POST on reload.
  const beforeRefresh = creates;
  await navigate();
  assert.equal(creates, beforeRefresh);
  await text('Top-up unresolved');
  await shot('unresolved');
  console.log('Wire requests including simulated connection loss:', creates);
  assert.equal(await evaluate('Number(sessionStorage.creations)'), 2);
  const afterLoss = creates;
  await wait(1800);
  assert.equal(creates, afterLoss);
  assert.equal(await evaluate("document.querySelector('button[type=submit]').disabled"), true);
  console.log('Wallet mock lifecycle passed at seven widths. Evidence', out);
} finally {
  ws?.close();
  browser.kill();
  await app.close();
  await rm(temp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
