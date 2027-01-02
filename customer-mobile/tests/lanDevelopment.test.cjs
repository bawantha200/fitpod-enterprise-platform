'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { once } = require('node:events');
const fs = require('node:fs');
const http = require('node:http');
const https = require('node:https');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const { checkBackend, createMetroRelay } = require('../scripts/lan-metro.cjs');
const { readLanTls } = require('../../scripts/lan-development.cjs');
const { XML } = require('expo/config-plugins');
const withUsbDebugTrust = require('../plugins/withUsbDebugTrust');
const { load } = require('./helpers/groupBookingApiRender');

test('Simple LAN checks the bridge before creating a top-up and reconciles an uncertain SDK result', async t => {
  const previous = process.env.EXPO_PUBLIC_FITPOD_PROFILE;
  const previousDev = globalThis.__DEV__;
  globalThis.__DEV__ = true;
  process.env.EXPO_PUBLIC_FITPOD_PROFILE = 'lan';
  t.after(() => {
    if (previousDev === undefined) delete globalThis.__DEV__;
    else globalThis.__DEV__ = previousDev;
    if (previous === undefined) delete process.env.EXPO_PUBLIC_FITPOD_PROFILE;
    else process.env.EXPO_PUBLIC_FITPOD_PROFILE = previous;
  });
  const native = {};
  const stages = [];
  t.mock.method(console, 'info', (_, stage) => stages.push(stage));
  let launches = 0;
  const sdk = load('features/payments/payHereSdk.js', {
    'react-native': { NativeModules: native },
    '@payhere/payhere-mobilesdk-reactnative': { default: {
      startPayment(fields, _success, failure) {
        launches++;
        assert.equal(fields.sandbox, true);
        assert.equal(fields.order_id, 'WT-261229-ABC123');
        assert.equal(Object.hasOwn(fields, 'hash'), false);
        failure('private provider details');
      },
    } },
  });
  const order = { sandbox: true, merchantId: 'test', orderId: 'WT-261229-ABC123', items: 'Top-up',
    firstName: 'Test', lastName: 'User', email: 'private@example.invalid', phone: '0770000000',
    address: 'Colombo', city: 'Colombo', country: 'Sri Lanka', amount: '100.00', currency: 'LKR',
    notifyUrl: 'https://fixture.invalid/api/wallet/payhere/notify' };
  let pending = null;
  let status = { status: 'pending' };
  let posts = 0;
  let available = true;
  const local = new Map();
  const request = { async paymentRequest(url, options) {
      if (url === '/wallet') return { requestKey: require('node:crypto').randomUUID() };
      if (url.endsWith('/pending')) return pending;
      if (options) {
        posts++;
        if (!available) throw Object.assign(new Error('PayHere is temporarily unavailable.'), { status: 503 });
        pending = { orderId: order.orderId };
        return order;
      }
      if (!pending && url.startsWith('/wallet/topups/')) throw Object.assign(new Error('Missing'), { status: 404 });
      return status;
    } };
  const attempts = load('features/payments/walletAttempt.js', {
    './payHereSdk': sdk, './paymentRequest': request, '../../config/api': { USER_KEY: 'user' },
    'react-native': { NativeModules: native },
    '@react-native-async-storage/async-storage': {
      getItem: k => k === 'user' ? JSON.stringify({ id: 'test' }) : local.get(k) || null,
      setItem: (k,v) => local.set(k,v), removeItem: k => local.delete(k),
    },
  });
  const service = load('services/paymentService.js', {
    '../features/payments/payHereSdk': sdk, '../features/payments/walletAttempt': attempts,
    '../features/payments/paymentRequest': request,

  });
  await assert.rejects(service.startPayment({ amount: 100 }), /unavailable/);
  assert.equal(posts, 0);
  native.PayhereOfficial = {};
  assert.throws(() => sdk.requirePayHere(), /unavailable/);
  native.PayhereOfficial.startPayment = () => {};
  assert.throws(() => sdk.openPayHere({ ...order, phone: '' }), /incomplete/);
  available = false;
  await assert.rejects(service.startPayment({ amount: 100 }), { status: 503 });
  available = true;
  assert.deepEqual(await service.startPayment({ amount: 100 }), {
    status: 'pending', orderId: order.orderId, checkout: 'error', diagnostic: 'SDK_ERROR_UNRECOGNIZED_MESSAGE',
  });
  assert.equal((await service.startPayment({ amount: 100 })).status, 'pending');
  assert.equal(launches, 1);
  assert.equal(posts, 2);
  assert.deepEqual(stages, ['MODULE_UNAVAILABLE', 'MODULE_UNAVAILABLE', 'INVALID_CHECKOUT', 'SDK_START', 'SDK_ERROR_UNRECOGNIZED_MESSAGE']);
  status = { status: 'paid', newBalance: null };
  assert.equal((await service.checkTopup(order.orderId)).status, 'pending');
  status = { orderId:order.orderId,transactionId:'ledger',verification:'credited',creditConfirmed:true,status: 'paid', newBalance: 240, amount: 100 };
  assert.deepEqual(await service.checkTopup(order.orderId), { status: 'success', orderId: order.orderId, newBalance: 240, amount: 100 });
  status = { status: 'failed' };
  assert.equal((await service.checkTopup(order.orderId)).status, 'failed');
});

test('Simple LAN Android sends only fixed SDK stages to Metro and suppresses production diagnostics', async t => {
  const { createPayHereDiagnosticMiddleware } = require('../scripts/metro-payhere-diagnostics.cjs');
  const { diagnosticPrefix } = require('../src/features/payments/payHereDiagnosticStages.cjs');
  const metroHost = '192.168.4.12:8098';
  const received = [];
  const requests = [];
  const diagnostic = createPayHereDiagnosticMiddleware(metroHost, (label, stage) => received.push([label, stage]));
  const server = http.createServer((req, res) => diagnostic(req, res, () => { res.statusCode = 404; res.end(); }));
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  const local = `http://127.0.0.1:${server.address().port}`;
  const postStage = (path, { headers, body } = {}) => new Promise((resolve, reject) => {
    const req = http.request(local + path, {
      method: 'POST', headers: { Host: metroHost, 'Content-Length': Buffer.byteLength(body || ''), ...headers },
    }, res => {
      res.resume();
      resolve(res.statusCode);
    });
    req.on('error', reject);
    req.end(body);
  });

  const previousProfile = process.env.EXPO_PUBLIC_FITPOD_PROFILE;
  const previousUrl = process.env.EXPO_PUBLIC_FITPOD_LAN_METRO_URL;
  const previousDev = globalThis.__DEV__;
  process.env.EXPO_PUBLIC_FITPOD_PROFILE = 'lan';
  process.env.EXPO_PUBLIC_FITPOD_LAN_METRO_URL = `http://${metroHost}`;
  globalThis.__DEV__ = true;
  t.after(() => {
    if (previousProfile === undefined) delete process.env.EXPO_PUBLIC_FITPOD_PROFILE;
    else process.env.EXPO_PUBLIC_FITPOD_PROFILE = previousProfile;
    if (previousUrl === undefined) delete process.env.EXPO_PUBLIC_FITPOD_LAN_METRO_URL;
    else process.env.EXPO_PUBLIC_FITPOD_LAN_METRO_URL = previousUrl;
    if (previousDev === undefined) delete globalThis.__DEV__;
    else globalThis.__DEV__ = previousDev;
  });
  t.mock.method(globalThis, 'fetch', (url, options) => {
    assert.equal(new URL(url).host, metroHost);
    assert.deepEqual(options, { method: 'POST', credentials: 'omit', redirect: 'error' });
    const response = postStage(new URL(url).pathname);
    requests.push(response);
    return response;
  });
  const modules = {
    'react-native': { Platform: { OS: 'android' }, NativeModules: { PayhereOfficial: { startPayment() {} } } },
    '@payhere/payhere-mobilesdk-reactnative': { default: { startPayment(_, __, fail) {
      fail(new Error('Invalid hash for private.customer@example.invalid, token=private, card=4111111111111111'));
    } } },
  };
  const order = { sandbox: true, merchantId: 'test', orderId: 'BK-TEST', items: 'Booking',
    firstName: 'Synthetic', lastName: 'Test', phone: '0770000000', email: 'test@example.invalid',
    address: 'Colombo', city: 'Colombo', country: 'Sri Lanka', amount: '100.00', currency: 'LKR',
    notifyUrl: 'https://fixture.invalid/api/wallet/payhere/notify' };
  const { openPayHere } = load('features/payments/payHereSdk.js', modules);
  const result = await openPayHere(order);
  assert.deepEqual(result, { type: 'error', diagnostic: 'SDK_INVALID_SIGNATURE' });
  for (const status of await Promise.all(requests)) assert.equal(status, 204);
  assert.deepEqual(received.map(([, stage]) => stage).sort(), ['SDK_INVALID_SIGNATURE', 'SDK_START', 'SDK_WRAPPER_READY']);
  assert.equal(await postStage(diagnosticPrefix + 'SDK_START', { headers: { Origin: 'http://other.invalid' } }), 403);
  assert.equal(await postStage(diagnosticPrefix + 'SDK_START', { body: 'raw private content' }), 400);
  assert.equal(await postStage(diagnosticPrefix + 'untrusted'), 404);
  assert.equal(received.length, 3);
  globalThis.__DEV__ = false;
  const production = load('features/payments/payHereSdk.js', modules);
  assert.deepEqual(await production.openPayHere(order), { type: 'error' });
  assert.equal(requests.length, 3);
});

test('Android native PayHere privacy patch removes the bridge log and is safe to apply twice', () => {
  const { disablePaymentLogging } = require('../plugins/withPayHereLogPrivacy');
  const pkg = require.resolve('@payhere/payhere-mobilesdk-reactnative/package.json');
  const source = fs.readFileSync(path.join(path.dirname(pkg), 'android', 'src', 'main', 'java', 'lk', 'payhere', 'PayhereOfficialModule.java'), 'utf8');
  const patched = disablePaymentLogging(source);
  assert.doesNotMatch(patched, /Log\.d\("PayHere"/);
  assert.match(patched, /public void startPayment\(/);
  assert.equal(disablePaymentLogging(patched), patched);
});

test('SDK errors expose only known Android messages and bounded HTTP codes', () => {
  const { sdkErrorStage, isPayHereStage } = require('../src/features/payments/payHereDiagnosticStages.cjs');
  for (const [input, expected] of [
    ['Invalid amount', 'SDK_INVALID_AMOUNT'],
    ['Invalid merchant ID', 'SDK_INVALID_MERCHANT_ID'],
    ['Unknown Error Occurred. PayHere Response was null.', 'SDK_RESPONSE_WITHOUT_DATA'],
    ['Unknown error occurred while extracting error message', 'SDK_RESPONSE_PARSE_FAILED'],
    ['Init Payment method call failed with HTTP 429 for private.customer@example.invalid', 'SDK_PROVIDER_HTTP_429'],
    ['The package name private.application.name was not accepted', 'SDK_APP_REGISTRATION_ERROR'],
    ['Unrecognized provider value private.customer@example.invalid', 'SDK_ERROR_UNRECOGNIZED_MESSAGE'],
    [{ message: 'raw provider data' }, 'SDK_ERROR_UNRECOGNIZED_OBJECT'],
    [new Error('Init Payment method call failed: read timed out'), 'SDK_NETWORK_TIMEOUT'],
    ['Invalid notify_url https://private.invalid', 'SDK_INVALID_CALLBACK_URL'],
    ['Merchant account is disabled', 'SDK_MERCHANT_INACTIVE'],
    ['Order ID already exists', 'SDK_DUPLICATE_ORDER'],
    ['PHResponse{status=-7, data=private}', 'SDK_SESSION_EXPIRED'],
    ['Error code: -4', 'SDK_NETWORK_ERROR'],
    [{ code: -3, message: 'private data' }, 'SDK_PARAMETER_VALIDATION'],
    [{ code: 403 }, 'SDK_PROVIDER_HTTP_403'],
    [{ code: 'private-token', message: 'private data' }, 'SDK_ERROR_UNRECOGNIZED_OBJECT'],
    ['Payment declined for private.customer@example.invalid', 'SDK_PAYMENT_DECLINED'],
    ['Unrecognized code 123456789', 'SDK_ERROR_UNRECOGNIZED_MESSAGE'],
    [null, 'SDK_ERROR_MESSAGE_MISSING'],
    [123456789, 'SDK_ERROR_UNEXPECTED_TYPE'],
  ]) {
    assert.equal(sdkErrorStage(input), expected);
    assert.ok(isPayHereStage(expected));
  }
  assert.equal(isPayHereStage('SDK_PROVIDER_HTTP_123'), false);
});

test('shared Simple LAN build needs no CA files and generates debug-only HTTP policy', async t => {
  const { build } = require('../eas.json');
  const profile = build.development;
  assert.equal(profile.developmentClient, true);
  assert.equal(profile.distribution, 'internal');
  assert.equal(profile.android.buildType, 'apk');
  assert.match(profile.android.gradleCommand, /assembleDebug -PfitpodTrackBAllowProviderAuth=true/);
  assert.equal(profile.env.FITPOD_SIMPLE_LAN_DEBUG, 'true');
  assert.equal(profile.env.FITPOD_DEVELOPMENT_APP, 'true');
  const configure = require('../app.config');
  const { expo: original } = require('../app.json');
  assert.equal(build['development-secure'].env.FITPOD_SHARED_DEBUG, 'true');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'fitpod-simple-'));
  const keys = ['EAS_BUILD_PROFILE', 'FITPOD_SHARED_DEBUG', 'FITPOD_SIMPLE_LAN_DEBUG', 'FITPOD_DEVELOPMENT_APP',
    'FITPOD_ANDROID_DEBUG_CA_FILE', 'FITPOD_ANDROID_LAN_CA_FILE'];
  const saved = keys.map(key => process.env[key]);
  t.after(() => {
    keys.forEach((key, i) => {
      if (saved[i] === undefined) delete process.env[key];
      else process.env[key] = saved[i];
    });
    fs.rmSync(root, { recursive: true, force: true });
  });
  keys.forEach(key => delete process.env[key]);
  Object.assign(process.env, profile.env);
  for (const name of ['production', 'preview']) {
    process.env.EAS_BUILD_PROFILE = name;
    assert.deepEqual(withUsbDebugTrust({}), {});
    assert.equal(configure({ config: original }), original);
  }
  process.env.EAS_BUILD_PROFILE = 'development';
  assert.equal(configure({ config: original }).android.package, 'com.fitpod.customer.dev');
  assert.equal(configure({ config: original }).slug, 'fitpod');
  const debug = path.join(root, 'app/src/debug');
  fs.mkdirSync(debug, { recursive: true });
  const manifest = path.join(debug, 'AndroidManifest.xml');
  fs.writeFileSync(manifest, '<manifest xmlns:android="http://schemas.android.com/apk/res/android"><application android:label="fixture"/></manifest>');
  const apply = () => withUsbDebugTrust({}).mods.android.dangerous({
    modRequest: { platformProjectRoot: root, platform: 'android', modName: 'dangerous' },
  });
  await apply();
  await apply();
  const app = (await XML.readXMLAsync({ path: manifest })).manifest.application[0];
  assert.equal(app.provider.length, 1);
  assert.equal(app.provider[0].$['android:exported'], 'false');
  assert.equal(app.$['android:networkSecurityConfig'], '@xml/fitpod_simple_lan_security');
  const policy = await XML.readXMLAsync({ path: path.join(debug, 'res/xml/fitpod_simple_lan_security.xml') });
  const base = policy['network-security-config']['base-config'][0];
  assert.equal(base.$.cleartextTrafficPermitted, 'true');
  assert.deepEqual(base['trust-anchors'][0].certificates.map(item => item.$.src), ['system']);
  assert.equal(fs.existsSync(path.join(debug, 'res/raw')), false);
  assert.deepEqual(fs.readdirSync(path.join(root, 'app/src')), ['debug']);
});

test('Simple LAN preflight checks the HTTP profile and rejects redirects', async t => {
  let status = 200;
  let mode = 'simple';
  const server = http.createServer((req, res) => {
    assert.equal(req.headers.authorization, undefined);
    assert.equal(req.headers.cookie, undefined);
    res.writeHead(status, { 'X-FitPod-LAN-Mode': mode, Location: '/other' });
    res.end('{"success":true}');
  }).listen(0, '127.0.0.1');
  t.after(() => server.close());
  await once(server, 'listening');
  const lan = { simple: true, api: 'http://127.0.0.1:' + server.address().port + '/api' };
  await checkBackend(lan);
  mode = 'secure';
  await assert.rejects(checkBackend(lan));
  mode = 'simple';
  status = 307;
  await assert.rejects(checkBackend(lan));
});

test('Expo dev-client QR resolves Simple LAN, Secure LAN and USB proxy URLs', async t => {
  const previous = process.env.FITPOD_DEVELOPMENT_APP;
  t.after(() => {
    if (previous === undefined) delete process.env.FITPOD_DEVELOPMENT_APP;
    else process.env.FITPOD_DEVELOPMENT_APP = previous;
  });
  process.env.FITPOD_DEVELOPMENT_APP = 'true';
  const cli = path.dirname(require.resolve('@expo/cli/package.json', { paths: [path.dirname(require.resolve('expo/package.json'))] }));
  const { UrlCreator } = require(path.join(cli, 'build/src/start/server/UrlCreator.js'));
  const { exp } = require('expo/config').getConfig(path.join(__dirname, '..'));
  const scheme = require('expo-dev-client/getDefaultScheme')(exp);
  assert.equal(scheme, 'exp+fitpod');
  for (const proxy of ['http://10.20.1.4:8098', 'https://10.20.1.4:8098', 'http://localhost:8098']) {
    const creator = await UrlCreator.init({ hostType: 'localhost', scheme }, {
      getPort: () => 8099, getProxyUrl: () => proxy,
    });
    const qr = new URL(creator.constructDevClientUrl());
    assert.equal(qr.protocol, scheme + ':');
    assert.equal(qr.searchParams.get('__expo_url'), proxy);
  }
});

test('LAN Axios requests reject foreign URLs before reading a stored token', async () => {
  const baseURL = 'https://192.168.2.34:5105/api';
  let reads = 0;
  let intercept;
  load('services/api/apiClient.js', {
    '../../config/api': { API_BASE_URL: baseURL, LAN_DEVELOPMENT: true },
    '../authSessionService': { getStoredAuthToken: async () => { reads++; return 'fixture-token'; } },
    axios: { create: () => ({
      interceptors: {
        request: { use: callback => { intercept = callback; } },
        response: { use: () => {} },
      },
    }) },
  });
  for (const url of ['https://example.invalid/api', '//example.invalid/api', '/../../staff', '/\\other']) {
    await assert.rejects(intercept({ baseURL, url, headers: {} }), /selected local API/);
  }
  await assert.rejects(intercept({ baseURL: 'https://example.invalid/api', url: '/wallet' }));
  assert.equal(reads, 0);
  const config = await intercept({ baseURL, url: '/wallet', headers: {} });
  assert.equal(config.headers.Authorization, 'Bearer fixture-token');
  assert.equal(config.maxRedirects, 0);
});

test('Simple LAN rejects non-sandbox checkout before starting the native SDK', t => {
  const previous = process.env.EXPO_PUBLIC_FITPOD_PROFILE;
  t.after(() => {
    if (previous === undefined) delete process.env.EXPO_PUBLIC_FITPOD_PROFILE;
    else process.env.EXPO_PUBLIC_FITPOD_PROFILE = previous;
  });
  process.env.EXPO_PUBLIC_FITPOD_PROFILE = 'lan';
  const { openPayHere } = load('features/payments/payHereSdk.js', {});
  assert.throws(() => openPayHere({ sandbox: false }), /sandbox orders/);
  assert.throws(() => openPayHere({}), /sandbox orders/);
});

function certificates(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'fitpod-lan-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const openssl = (...args) => execFileSync('openssl', args, { cwd: root, stdio: 'ignore', windowsHide: true });
  openssl('req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1',
    '-subj', '/CN=FitPod LAN Development CA 0123456789abcdef0123456789abcdef',
    '-addext', 'basicConstraints=critical,CA:TRUE,pathlen:0', '-keyout', 'ca.key', '-out', 'ca.pem');
  openssl('req', '-new', '-newkey', 'rsa:2048', '-nodes', '-subj', '/CN=Fixture',
    '-keyout', 'server.key', '-out', 'server.csr');
  fs.writeFileSync(path.join(root, 'leaf.ext'), 'subjectAltName=IP:192.168.1.20\nextendedKeyUsage=serverAuth\n');
  openssl('x509', '-req', '-in', 'server.csr', '-CA', 'ca.pem', '-CAkey', 'ca.key', '-set_serial', '1',
    '-days', '1', '-extfile', 'leaf.ext', '-out', 'server.pem');
  return {
    root, address: '192.168.1.20', ca: path.join(root, 'ca.pem'),
    cert: path.join(root, 'server.pem'), key: path.join(root, 'server.key'),
  };
}

test('LAN TLS rejects stale IPs and key mismatches, and shared trust is debug-only', async t => {
  const lan = certificates(t);
  assert.ok(readLanTls(lan).cert);
  assert.throws(() => readLanTls({ ...lan, address: '192.168.1.21' }));
  assert.throws(() => readLanTls({ ...lan, key: path.join(lan.root, 'ca.key') }));
  const keys = ['FITPOD_SHARED_DEBUG', 'FITPOD_ANDROID_DEBUG_CA_FILE', 'FITPOD_ANDROID_LAN_CA_FILE'];
  const saved = keys.map(key => process.env[key]);
  t.after(() => keys.forEach((key, i) => {
    if (saved[i] === undefined) delete process.env[key];
    else process.env[key] = saved[i];
  }));
  process.env.FITPOD_SHARED_DEBUG = 'true';
  process.env.FITPOD_ANDROID_DEBUG_CA_FILE = lan.ca;
  delete process.env.FITPOD_ANDROID_LAN_CA_FILE;
  assert.throws(() => withUsbDebugTrust({}), /approved USB and LAN/);
  const debug = path.join(lan.root, 'app/src/debug');
  fs.mkdirSync(debug, { recursive: true });
  const manifest = path.join(debug, 'AndroidManifest.xml');
  fs.writeFileSync(manifest, '<manifest xmlns:android="http://schemas.android.com/apk/res/android"><application android:label="fixture"/></manifest>');
  const apply = () => withUsbDebugTrust({}).mods.android.dangerous({
    modRequest: { platformProjectRoot: lan.root, platform: 'android', modName: 'dangerous' },
  });
  process.env.FITPOD_ANDROID_LAN_CA_FILE = lan.key;
  await assert.rejects(apply, /public development CA/);
  process.env.FITPOD_ANDROID_LAN_CA_FILE = lan.ca;
  await apply();
  await apply();
  const app = (await XML.readXMLAsync({ path: manifest })).manifest.application[0];
  assert.equal(app.$['android:usesCleartextTraffic'], 'false');
  assert.equal(app.provider.length, 1);
  assert.equal(app.provider[0].$['android:exported'], 'false');
  const policy = (await XML.readXMLAsync({ path: path.join(debug, 'res/xml/fitpod_usb_security.xml') }))['network-security-config'];
  assert.equal(policy['base-config'][0].$.cleartextTrafficPermitted, 'false');
  assert.deepEqual(policy['domain-config'][1].domain, ['localhost']);
  assert.deepEqual(fs.readdirSync(path.join(lan.root, 'app/src')), ['debug']);
});

test('health probe rejects redirects and untrusted TLS without sending credentials', async t => {
  const lan = certificates(t);
  const tls = readLanTls(lan);
  let requests = 0;
  const server = https.createServer(tls, (req, res) => {
    requests++;
    assert.equal(req.headers.authorization, undefined);
    assert.equal(req.headers.cookie, undefined);
    res.writeHead(307, { Location: '/other' });
    res.end();
  }).listen(0, '127.0.0.1');
  t.after(() => server.close());
  await once(server, 'listening');
  const api = 'https://127.0.0.1:' + server.address().port + '/api';
  await assert.rejects(checkBackend({ api }, tls.ca), { code: 'ERR_TLS_CERT_ALTNAME_INVALID' });
  assert.equal(requests, 0);
  // Use a loopback fixture solely to exercise the redirect path.
  execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1',
    '-subj', '/CN=Fixture', '-addext', 'subjectAltName=IP:127.0.0.1',
    '-keyout', lan.key, '-out', lan.cert], { stdio: 'ignore', windowsHide: true });
  const cert = fs.readFileSync(lan.cert);
  server.setSecureContext({ cert, key: fs.readFileSync(lan.key) });
  await assert.rejects(checkBackend({ api }, cert), /Unexpected health response/);
  assert.equal(requests, 1);
});

test('Simple LAN traces Android manifest requests and redirects without disclosing headers or queries', async t => {
  const upstream = http.createServer((req, res) => {
    if (req.url.startsWith('/status')) {
      res.writeHead(302, { Location: '/private?token=fixture' });
      return res.end();
    }
    res.writeHead(200, { 'Content-Type': 'application/expo+json' });
    res.end(JSON.stringify({ launchAsset: { url: 'index.bundle?platform=android' } }));
  }).listen(0, '127.0.0.1');
  t.after(() => upstream.close());
  await once(upstream, 'listening');
  const events = [];
  const relay = createMetroRelay(null, upstream.address().port, undefined, event => events.push(event))
    .listen(0, '127.0.0.1');
  t.after(() => relay.stop());
  await once(relay, 'listening');
  const base = 'http://127.0.0.1:' + relay.address().port;
  const headers = { 'expo-platform': 'android', accept: 'application/expo+json,application/json',
    'Expo-AppMetrics-Skip': '1', 'expo-dev-client-id': 'private-installation',
    authorization: 'Bearer private-token', forwarded: `host="${new URL(base).host}";proto=http` };
  for (const method of ['HEAD','GET']) {
    const response = await fetch(base + '/?secret=fixture', { method, headers });
    assert.equal(response.status, 200);
    if (method === 'GET') {
      const manifest = await response.json();
      assert.equal(new URL(manifest.launchAsset.url, base).origin, base);
    }
  }
  const redirect = await fetch(base + '/status?secret=fixture', { redirect: 'manual' });
  assert.equal(redirect.status, 302);
  assert.deepEqual(events.filter(event => !event.endsWith('connection')), [
    'HEAD /', 'HEAD / 200', 'GET /', 'GET / 200', 'GET /status', 'GET /status 302 redirect',
  ]);
});

test('LAN shutdown disconnects an active Fast Refresh socket and releases the relay port', { timeout: 5000 }, async t => {
  const metro = net.createServer(socket => {
    socket.on('data', () => socket.write('HTTP/1.1 101 Switching Protocols\r\nConnection: Upgrade\r\nUpgrade: websocket\r\n\r\n'));
  }).listen(0, '127.0.0.1');
  t.after(() => metro.close());
  await once(metro, 'listening');
  const relay = createMetroRelay(null, metro.address().port).listen(0, '127.0.0.1');
  t.after(() => relay.stop());
  await once(relay, 'listening');
  const port = relay.address().port;
  const request = http.get({ host: '127.0.0.1', port, path: '/hot',
    headers: { Connection: 'Upgrade', Upgrade: 'websocket' } });
  const [response, socket] = await once(request, 'upgrade');
  t.after(() => socket.destroy());
  assert.equal(response.statusCode, 101);
  const closed = Promise.all([once(relay, 'close'), once(socket, 'close')]);
  relay.stop();
  await closed;
  const restarted = createMetroRelay(null, metro.address().port).listen(port, '127.0.0.1');
  t.after(() => restarted.stop());
  await once(restarted, 'listening');
});

test('Metro relay preserves upgrade traffic and rejects plaintext', async t => {
  const lan = certificates(t);
  const credentials = readLanTls(lan);
  const metro = http.createServer().listen(0, '127.0.0.1');
  t.after(() => metro.close());
  await once(metro, 'listening');
  metro.on('upgrade', (req, socket) => {
    assert.equal(req.url, '/hot');
    socket.end('HTTP/1.1 101 Switching Protocols\r\nConnection: Upgrade\r\nUpgrade: websocket\r\n\r\n');
  });
  const relay = createMetroRelay(credentials, metro.address().port).listen(0, '127.0.0.1');
  t.after(() => relay.close());
  await once(relay, 'listening');
  const port = relay.address().port;
  await assert.rejects(fetch('http://127.0.0.1:' + port + '/hot'));
  const request = https.get({
    host: '127.0.0.1', port, path: '/hot', ca: credentials.ca,
    checkServerIdentity: (_, cert) => require('node:tls').checkServerIdentity(lan.address, cert),
    headers: { Connection: 'Upgrade', Upgrade: 'websocket' },
  });
  const [response, socket] = await once(request, 'upgrade');
  socket.destroy();
  assert.equal(response.statusCode, 101);
});
