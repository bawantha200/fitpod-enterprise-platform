const assert = require('node:assert/strict');
const { spawn, execFileSync } = require('node:child_process');
const { randomBytes } = require('node:crypto');
const { once } = require('node:events');
const fs = require('node:fs/promises');
const http = require('node:http');
const https = require('node:https');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const webOrigin = 'https://localhost:5173';
const staffHeaders = { Host: 'localhost:5173', Origin: webOrigin, 'X-FitPod-Operational-Staff': 'v1' };
const auth = '/api/staff/auth/';
const backend = path.resolve(__dirname, '../..');
const web = path.resolve(backend, '../web-app');

async function freePort() {
  const probe = net.createServer().listen(0, '127.0.0.1');
  await once(probe, 'listening');
  const { port } = probe.address();
  await new Promise(resolve => probe.close(resolve));
  return port;
}

function request(url, { method = 'GET', headers, body, ca } = {}) {
  const transport = url.startsWith('https:') ? https : http;
  return new Promise((resolve, reject) => {
    const handle = transport.request(url, { method, headers, ca, timeout: 8000 }, response => {
      let text = '';
      response.setEncoding('utf8').on('data', data => { text += data; });
      response.on('end', () => resolve({ status: response.statusCode, text, cookie: response.headers['set-cookie']?.[0] }));
    });
    handle.on('error', reject);
    handle.on('timeout', () => handle.destroy(new Error('Staff startup fixture request timed out')));
    handle.end(body && JSON.stringify(body));
  });
}

async function launch(t, directory, pool, tlsPort, staffEnabled) {
  // Only the endpoint check sees this URL. The preload directs queries to loopback.
  const script = await fs.readFile(path.join(backend, 'scripts/apply-auth-migrations.cjs'), 'utf8');
  const endpoint = script.match(/const productionPooler = '([^']+)'/)[1];
  const dotenv = 'DATABASE_URL=postgresql://' + (staffEnabled ? endpoint : '127.0.0.1') + '/postgres\n'
    + (staffEnabled ? 'FITPOD_SHARED_STAFF_DATABASE_URL=postgresql://fitpod_fixture@' + endpoint + '/fitpod_db' : '');
  await fs.writeFile(path.join(directory, '.env'), dotenv);
  const { host, port, user, password, database } = pool.options;
  const child = spawn(process.execPath, ['--require', path.join(__dirname, 'staffLocalStartupPreload.cjs'),
    path.join(backend, 'src/server.js'), '--local-development'], {
    cwd: directory,
    env: {
      SystemRoot: process.env.SystemRoot,
      PATH: process.env.PATH,
      NODE_ENV: 'development',
      PORT: '0',
      STAFF_JWT_SIGNING_KEY: randomBytes(32).toString('base64url'),
      JWT_SECRET: randomBytes(32).toString('hex'),
      FITPOD_LOCAL_TLS_CERT: path.join(directory, 'cert.pem'),
      FITPOD_LOCAL_TLS_KEY: path.join(directory, 'key.pem'),
      FITPOD_LOCAL_API_TLS_PORT: String(tlsPort),
      FITPOD_LOCAL_PAUSE_JOBS: 'true',
      FITPOD_STARTUP_FIXTURE: JSON.stringify({ database: { host, port, user, password, database } }),
    },
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const closed = once(child, 'close');
  const stop = async () => {
    if (child.exitCode === null && !child.signalCode) child.kill();
    await closed;
  };
  t.after(stop);
  const httpPort = await new Promise((resolve, reject) => {
    let output = '';
    const deadline = setTimeout(() => reject(new Error('Staff startup fixture did not listen')), 12000);
    child.stdout.on('data', chunk => {
      output += chunk;
      const port = output.match(/FitPod Backend running on port (\d+)/)?.[1];
      const mode = staffEnabled ? 'Shared Staff routes registered.' : 'Shared Staff routes disabled.';
      if (port && output.includes(mode)) {
        clearTimeout(deadline);
        resolve(port);
      }
    });
    child.stderr.resume();
    closed.then(([code]) => { clearTimeout(deadline); reject(new Error('Staff startup fixture exited with status ' + code)); }, reject);
  });
  return { httpPort, stop };
}

async function verifyCoreOnly(t, pool) {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'fitpod-staff-core-'));
  t.after(() => fs.rm(directory, { recursive: true, force: true, maxRetries: 5 }));
  const ca = await certificate(directory);
  const port = await freePort();
  const child = await launch(t, directory, pool, port, true);
  try {
    const get = path => request('https://127.0.0.1:' + port + '/api/' + path, { ca, headers: staffHeaders });
    for (const path of ['staff/auth/me','admin/staff','admin/roles','admin/permissions']) {
      assert.equal((await get(path)).status, 401, path);
    }
    assert.equal((await get('staff/cafe/orders')).status, 503);
    assert.equal((await get('staff/cafe/orders/walk-in')).status, 503);
  } finally { await child.stop(); }
}

async function verifyLocalStaffStartup(t, { pool, email, password, customerPassword, menuItemId }) {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'fitpod-staff-startup-'));
  t.after(() => fs.rm(directory, { recursive: true, force: true, maxRetries: 5 }));
  const ca = await certificate(directory);
  const cert = path.join(directory, 'cert.pem');
  const key = path.join(directory, 'key.pem');

  const tlsPort = await freePort();
  const names = ['FITPOD_LOCAL_TLS_CERT', 'FITPOD_LOCAL_TLS_KEY', 'FITPOD_LOCAL_TLS_CA', 'FITPOD_LOCAL_API_TLS_PORT', 'FITPOD_LOCAL_ADMIN'];
  const previous = names.map(name => process.env[name]);
  const { loadConfigFromFile, createServer } = await import(pathToFileURL(require.resolve('vite', { paths: [web] })).href);
  const config = await (async () => {
    Object.assign(process.env, {
      FITPOD_LOCAL_TLS_CERT: cert, FITPOD_LOCAL_TLS_KEY: key, FITPOD_LOCAL_TLS_CA: cert,
      FITPOD_LOCAL_API_TLS_PORT: String(tlsPort), FITPOD_LOCAL_ADMIN: 'true',
    });
    try {
      return await loadConfigFromFile({ command: 'serve', mode: 'development', isPreview: false },
        path.join(web, 'vite.config.js'), web, 'error', undefined, 'native');
    } finally {
      names.forEach((name, index) => {
        if (previous[index] === undefined) delete process.env[name];
        else process.env[name] = previous[index];
      });
    }
  })();
  const vite = await createServer({ ...config.config, root: web, configFile: false, envDir: false, cacheDir: path.join(directory, 'vite'),
    server: { ...config.config.server, host: '127.0.0.1', port: 0, hmr: false, watch: null } });
  await vite.listen();
  t.after(() => vite.close());
  const origin = 'https://127.0.0.1:' + vite.httpServer.address().port;
  const direct = 'https://127.0.0.1:' + tlsPort;
  const call = (url, { method, body, cookie, headers = staffHeaders } = {}) => request(url, {
    ca, method, body, headers: { ...headers, ...(body && { 'Content-Type': 'application/json' }), ...(cookie && { Cookie: cookie }) },
  });
  const ordinary = await launch(t, directory, pool, tlsPort, false);
  const raw = await request('http://127.0.0.1:' + ordinary.httpPort + auth + 'me');
  assert.deepEqual([raw.status, raw.text], [404, 'Not Found']);
  for (const source of [direct, origin]) {
    const missing = await call(source + auth + 'me');
    assert.deepEqual([missing.status, JSON.parse(missing.text)], [404, { success: false, message: 'Route not found' }]);
  }
  await ordinary.stop();

  const staffServer = await launch(t, directory, pool, tlsPort, true);
  const customerOrigin = 'http://127.0.0.1:' + staffServer.httpPort;
  const health = await request(customerOrigin + '/api/health');
  assert.equal(health.status, 200);
  assert.equal(JSON.parse(health.text).data.database_name, 'postgres');
  assert.equal((await request(customerOrigin + auth + 'me')).text, 'Not Found');
  for (const source of [direct, origin]) {
    assert.equal((await call(source + auth + 'me')).status, 401);
    assert.equal((await call(source + auth + 'me', { headers: {} })).status, 403);
  }
  const login = await call(origin + auth + 'login', { method: 'POST', body: { email, password } });
  assert.equal(login.status, 200);
  assert.match(login.cookie, /^__Host-fitpod-operational-staff=/);
  assert.match(login.cookie, /;\s*Secure/i);
  assert.match(login.cookie, /;\s*HttpOnly/i);
  const cookie = login.cookie.split(';', 1)[0];
  for (const action of ['me', 'session', 'refresh']) {
    const result = await call(origin + auth + action, { method: action === 'refresh' ? 'POST' : 'GET', cookie });
    assert.equal(result.status, 200, action);
    assert.equal(JSON.parse(result.text).data.id, JSON.parse(login.text).data.id, action);
  }
  await staffServer.stop();
  const restarted = await launch(t, directory, pool, tlsPort, true);
  assert.equal((await call(origin + auth + 'me', { cookie })).status, 200);
  assert.equal((await call(origin + '/api/staff/cafe/orders')).status, 401);
  assert.equal((await call(origin + '/api/staff/cafe/menu', { cookie })).status, 200);
  assert.equal((await call(origin + '/api/staff/cafe/menu/' + menuItemId + '/availability', {
    method: 'PATCH', cookie, body: { isAvailable: true, version: 'fixture' },
  })).status, 403);
  assert.equal((await call(origin + auth + 'logout', {
    method: 'POST', cookie, headers: { ...staffHeaders, Origin: 'https://other.invalid' },
  })).status, 403);
  assert.equal((await call(origin + auth + 'logout', { method: 'POST', cookie })).status, 204);
  assert.equal((await call(origin + auth + 'me', { cookie })).status, 401);
  const customer = await call('http://127.0.0.1:' + restarted.httpPort + '/api/auth/login', {
    method: 'POST', headers: {}, body: { email: 'phase05-customer@fixture.invalid', password: customerPassword },
  });
  assert.equal(customer.status, 200);
  assert.ok(JSON.parse(customer.text).data.token);
  await restarted.stop();
}

async function certificate(directory) {
  const cert = path.join(directory, 'cert.pem');
  const key = path.join(directory, 'key.pem');
  execFileSync(process.env.FITPOD_TEST_OPENSSL || 'openssl', ['req', '-x509', '-newkey', 'rsa:2048',
    '-nodes', '-days', '1', '-subj', '/CN=localhost', '-addext', 'subjectAltName=DNS:localhost,IP:127.0.0.1',
    '-keyout', key, '-out', cert], { stdio: 'ignore', windowsHide: true });
  return fs.readFile(cert);
}

module.exports = { verifyLocalStaffStartup, verifyCoreOnly };
