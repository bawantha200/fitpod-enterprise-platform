const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { EventEmitter, once } = require('node:events');
const { PassThrough } = require('node:stream');
const test = require('node:test');
const { createSimpleLanPayhere, ngrokEnvironment, tunnelUrl, verifyTunnel } = require('../scripts/simple-lan-payhere.cjs');
const { CALLBACK_PORT, createIntake } = require('../scripts/sandbox-callback-intake.cjs');

const addr = `http://127.0.0.1:${CALLBACK_PORT}`;
const path = '/api/wallet/payhere/notify';
const origin = 'https://fixture-one.ngrok-free.dev';
const endpoint = (public_url, addr) => ({ proto: 'https', public_url, config: { addr, inspect: false } });

function fakeAgent() {
  const child = new EventEmitter();
  child.stdout = new PassThrough();
  child.stderr = new PassThrough();
  child.kill = () => child.emit('close');
  return child;
}

async function listen(app, port = 0) {
  const server = app.listen(port, '127.0.0.1');
  await once(server, 'listening');
  return server;
}

test('ngrok uses standard user config discovery without inheriting backend secrets', () => {
  assert.deepEqual(ngrokEnvironment({ Path: '/fixture/bin', LOCALAPPDATA: '/fixture/user', NGROK_AUTHTOKEN: 'synthetic',
    PAYHERE_MERCHANT_SECRET: 'private', DATABASE_URL: 'private', JWT_SECRET: 'private' }), {
    Path: '/fixture/bin', LOCALAPPDATA: '/fixture/user', NGROK_AUTHTOKEN: 'synthetic',
  });
  assert.equal(tunnelUrl(endpoint(origin, addr)), origin + path);
  assert.equal(tunnelUrl(endpoint(origin, `127.0.0.1:${CALLBACK_PORT}`)), origin + path);
  for (const url of [`http://${new URL(origin).hostname}`, `${origin}/unverified`, 'https://host.invalid',
    'https://user@fixture-one.ngrok-free.dev', `${origin}?extra=1`]) {
    assert.equal(tunnelUrl(endpoint(url, addr)), null);
  }
  assert.equal(tunnelUrl(endpoint(origin, 'http://127.0.0.1:5105')), null);
  assert.equal(tunnelUrl({ ...endpoint(origin, addr), config: { addr, inspect: true } }), null);
});

test('authenticated sandbox readiness requires both the configured upstream and this exact loopback listener', async t => {
  const fetchLocal = globalThis.fetch;
  const previousSandbox = process.env.PAYHERE_SANDBOX;
  process.env.PAYHERE_SANDBOX = 'true';
  t.after(() => {
    if (previousSandbox === undefined) delete process.env.PAYHERE_SANDBOX;
    else process.env.PAYHERE_SANDBOX = previousSandbox;
  });

  let listener;
  let agent;
  let selectedServer;
  let tunnels = [];
  let offline = false;
  const reports = [];
  const runtime = createSimpleLanPayhere({
    async listen(options) {
      listener = await listen(createIntake(options));
      selectedServer = listener;
      return listener;
    },
    spawnAgent(command, args) {
      assert.equal(command, 'ngrok');
      assert.deepEqual(args.slice(0, 4), ['http', addr, '--url=https://', '--inspect=false']);
      agent = fakeAgent();
      return agent;
    },
    report: message => reports.push(message),
  });
  t.after(() => runtime.stop());
  const wrong = await listen(createIntake());
  t.after(() => new Promise(resolve => wrong.close(resolve)));
  t.mock.method(globalThis, 'fetch', (url, options) => {
    if (new URL(url).pathname === '/api/tunnels') {
      assert.equal(new URL(url).origin, 'http://127.0.0.1:4041');
      return Promise.resolve(Response.json({ tunnels }));
    }
    assert.equal(options.redirect, 'manual');
    if (offline) return Promise.reject(new Error('Fixture internet interruption'));
    return fetchLocal(`http://127.0.0.1:${selectedServer.address().port}${new URL(url).pathname}`, options);
  });
  await runtime.start();
  agent.stdout.write(JSON.stringify({ msg: 'starting web service', addr: '127.0.0.1:4041' }) + '\n');
  const advertise = (addr, url) => {
    tunnels = [endpoint(url, addr)];
    return agent.stdout.write(JSON.stringify({ msg: 'started tunnel', addr: 'diagnostic-only' }) + '\n');
  };
  assert.equal(await runtime.getNotifyUrl(), null);
  advertise('http://127.0.0.1:5105', origin);
  assert.equal(await runtime.getNotifyUrl(), null);
  selectedServer = wrong;
  advertise(addr, origin);
  assert.equal(await runtime.getNotifyUrl(), null);
  selectedServer = listener;
  assert.equal(await runtime.getNotifyUrl(), origin + path);
  assert.equal(runtime.isReady(), true);
  offline = true;
  assert.equal(await runtime.getNotifyUrl(), null);
  assert.equal(runtime.isReady(), false);
  offline = false;
  const replacement = 'https://fixture-two.ngrok-free.app';
  advertise(addr, replacement);
  assert.equal(await runtime.getNotifyUrl(), replacement + path);
  assert.ok(reports.includes('ngrok HTTPS tunnel ready'));
  assert.ok(reports.some(message => message.includes('correct ngrok HTTPS endpoint')));

  const loopback = `http://127.0.0.1:${listener.address().port}`;
  assert.equal((await fetchLocal(loopback + '/api/auth/login', { method: 'POST' })).status, 404);
  assert.equal((await fetchLocal(loopback + path)).status, 405);
  assert.equal((await fetchLocal(loopback + path, { method: 'POST', body: '{}' })).status, 415);
  assert.equal((await fetchLocal(loopback + path, { method: 'POST', body: new URLSearchParams({ order_id: ['A', 'B'] }) })).status, 400);
  const occupiedPort = listener.address().port;
  const duplicate = createSimpleLanPayhere({ listen: () => listen(createIntake(), occupiedPort),
    spawnAgent: () => assert.fail('Duplicate launcher started an ngrok agent'), report: message => reports.push(message) });
  await duplicate.start();
  assert.equal(await duplicate.getNotifyUrl(), null);
  assert.ok(reports.some(message => message.includes('already in use')));
  await duplicate.stop();
});

test('missing config, missing executable and authentication errors leave checkout unavailable', async t => {
  const messages = [];
  const report = message => messages.push(message);
  const noConfig = createSimpleLanPayhere({ listen: async () => { throw Object.assign(new Error(), { code: 'PAYHERE_CONFIG' }); },
    spawnAgent: () => assert.fail('An unconfigured listener started ngrok'), report });
  await noConfig.start();
  await noConfig.stop();
  for (const code of ['ENOENT', 'ERR_NGROK_4018']) {
    const child = fakeAgent();
    const runtime = createSimpleLanPayhere({ listen: () => listen(createIntake()), spawnAgent: () => child, report });
    t.after(() => runtime.stop());
    await runtime.start();
    if (code === 'ENOENT') child.emit('error', { code });
    else child.stderr.write(`${code} private agent text\n`);
    child.emit('close');
    assert.equal(await runtime.getNotifyUrl(), null);
  }
  assert.ok(messages.some(message => message.includes('sandbox merchant configuration')));
  assert.ok(messages.some(message => message.includes('install ngrok')));
  assert.ok(messages.some(message => message.includes('authenticate ngrok')));
  assert.ok(messages.every(message => !message.includes('private agent text')));
});

test('stopping the runtime releases the callback port and terminates only its own child', async t => {
  let listener;
  let owned;
  const child = () => spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { windowsHide: true });
  const unrelated = child();
  t.after(async () => {
    if (unrelated.exitCode !== null || unrelated.signalCode !== null) return;
    const closed = once(unrelated, 'close');
    unrelated.kill();
    await closed;
  });
  const runtime = createSimpleLanPayhere({
    async listen(options) { listener = await listen(createIntake(options)); return listener; },
    spawnAgent() { owned = child(); return owned; },
    verify: verifyTunnel,
    report() {},
  });
  t.after(() => runtime.stop());
  await runtime.start();
  const port = listener.address().port;
  const closed = once(owned, 'close');
  await runtime.stop();
  await closed;
  assert.equal(unrelated.exitCode, null);
  assert.equal(unrelated.killed, false);
  const restarted = await listen(createIntake(), port);
  await new Promise(resolve => restarted.close(resolve));
});
