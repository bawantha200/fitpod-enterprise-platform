const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const { randomBytes, randomUUID } = require('node:crypto');
const http = require('node:http');
const path = require('node:path');
const test = require('node:test');
const bcrypt = require('bcryptjs');
const cron = require('node-cron');
const { pgBin, startFixtureDatabase } = require('./fixtures/staffSessionPostgres');

function postLogin(url, headers, body) {
  return new Promise((resolve, reject) => {
    const request = http.request(url, { method: 'POST', headers: { ...headers, 'Content-Length': Buffer.byteLength(body) } }, response => {
      let text = '';
      response.setEncoding('utf8');
      response.on('data', chunk => { text += chunk; });
      response.on('error', reject);
      response.on('end', () => resolve({ status: response.statusCode, headers: response.headers, text }));
    });
    request.on('error', reject);
    request.end(body);
  });
}

test('standard HTTPS development fails closed before database startup without a staff key', () => {
  const backend = path.resolve(__dirname, '..');
  const result = spawnSync(process.execPath, [path.join(backend, 'src/server.js'), '--local-development'], {
    cwd: __dirname,
    env: {
      ...process.env,
      FITPOD_LOCAL_SHARED_ACCEPTANCE: 'false',
      DATABASE_URL: 'postgresql://fixture:fixture@127.0.0.1:1/fixture',
      NODE_ENV: 'development',
      FITPOD_LOCAL_ADMIN: '',
      PORT: '5000',
      STAFF_JWT_SIGNING_KEY: '',
    },
    encoding: 'utf8',
    timeout: 15_000,
  });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /A valid dedicated STAFF_JWT_SIGNING_KEY is required/);
  assert.doesNotMatch(result.stdout, /FitPod Backend running/);
});

test('LAN rejects production, live payments and unsafe launcher flags before database startup', () => {
  for (const settings of [{ NODE_ENV: 'production' }, { FITPOD_LOCAL_ADMIN: 'false' }, { PAYHERE_SANDBOX: 'false' },
    { FITPOD_LOCAL_PAUSE_JOBS: 'false' }, { FITPOD_LOCAL_SHARED_ACCEPTANCE: 'true' }]) {
    const result = spawnSync(process.execPath, [path.resolve(__dirname, '../src/server.js'), '--local-development', '--fitpod-simple-lan'], {
      cwd: __dirname,
      env: {
        ...process.env, NODE_ENV: 'development', FITPOD_LOCAL_ADMIN: 'true', FITPOD_LOCAL_PAUSE_JOBS: 'true',
        FITPOD_LOCAL_SHARED_ACCEPTANCE: 'false', FITPOD_SIMPLE_LAN_HOST: '10.0.0.23',
        PORT: '5105', FITPOD_LOCAL_API_TLS_PORT: '5106', PAYHERE_SANDBOX: 'true', ...settings,
      },
      encoding: 'utf8',
      timeout: 15000,
    });
    assert.equal(result.status, 1);
    assert.match(result.stderr, /requires the protected local development launcher/);
  }
});

test('insecure local development closes inherited Staff gates', () => {
  const names = ['API', 'RBAC', 'MANAGEMENT', 'WRITERS'].map(name => 'FITPOD_SHARED_STAFF_' + name);
  const previous = names.map(name => process.env[name]);
  try {
    names.forEach(name => { process.env[name] = 'inherited-fixture'; });
    const { configureLocalStaffDevelopment } = require('../src/config/localStaffDevelopment');
    configureLocalStaffDevelopment({ enabled: false });
    assert.deepEqual(names.map(name => process.env[name]), ['false', 'false', 'false', 'false']);
  } finally {
    names.forEach((name, index) => {
      if (previous[index] === undefined) delete process.env[name];
      else process.env[name] = previous[index];
    });
  }
});

test('default and Admin development share the normal server lifecycle', { skip: !pgBin, timeout: 120_000 }, async t => {
  const pool = await startFixtureDatabase(t);
  const databaseModule = require.resolve('../src/shared/db/db');
  const srcRoot = path.resolve(__dirname, '../src') + path.sep;

  const { configureLocalAdminDevelopment } = require('../src/config/localAdminDevelopment');
  const email = 'startup-admin@example.invalid';
  const password = 'startup fixture password';
  const adminId = randomUUID();
  await pool.query("INSERT INTO public.roles VALUES (1, 'ADMIN')");
  await pool.query("INSERT INTO public.users VALUES ($1, 'STAFF', 'ACTIVE', NULL, 'Startup Fixture', $2, $3)",
    [adminId, email, await bcrypt.hash(password, 4)]);
  await pool.query("INSERT INTO public.staff_profiles VALUES ($1, 1, 'STARTUP')", [adminId]);

  Object.assign(process.env, {
    NODE_ENV: 'development',
    STAFF_JWT_SIGNING_KEY: randomBytes(32).toString('base64url'),
    ADMIN_PERSISTENT_SESSIONS_ENABLED: 'false',
    GROUP_BOOKING_CREATION_ENABLED: 'false',
    GROUP_BOOKING_SETTLEMENT_ENABLED: 'false',
    PAID_BOOKING_CANCELLATION_ENABLED: 'false',
  });

  for (const adminEnabled of [false, true]) {
    if (adminEnabled) configureLocalAdminDevelopment();
    // Shutdown owns the application pool. Each startup needs fresh module
    // bindings and a separate pool against the same disposable database.
    for (const filename of Object.keys(require.cache)) {
      if (filename.startsWith(srcRoot)) delete require.cache[filename];
    }
    const { Pool } = require('pg');
    const appPool = new Pool({ ...pool.options, password: pool.options.password });
    require.cache[databaseModule] = { exports: appPool };
    const existingTasks = new Set(cron.getTasks().keys());
    const { startServer } = require('../src/server');
    const app = require('../src/app');
    const server = await startServer(0, '127.0.0.1');
    const tasks = [...cron.getTasks()].filter(([id]) => !existingTasks.has(id)).map(([, task]) => task);
    try {
      assert.equal(tasks.length, 1);
      assert.equal(app.locals.groupBooking.creationEnabled, false);
      assert.equal(app.locals.paidBookingCancellation.enabled, false);
      const port = server.address().port;
      const root = `http://127.0.0.1:${port}/api`;
      assert.equal((await (await fetch(root + '/health')).json()).data.database_name, 'postgres');
      assert.equal((await fetch(root + '/admin/bookings')).status, 401);

      const headers = { 'Content-Type': 'application/json' };
      if (adminEnabled) Object.assign(headers, {
        Origin: 'http://localhost:5173', Host: 'localhost:5173', 'X-FitPod-Staff-Request': 'browser-v1',
      });
      const login = await postLogin(root + '/admin/auth/login', headers, JSON.stringify({ email, password }));
      assert.equal(login.status, 200);
      const { data } = JSON.parse(login.text);
      assert.equal(Boolean(data.sessionRef), adminEnabled);
      const cookie = login.headers['set-cookie']?.[0];
      if (adminEnabled) {
        assert.match(cookie, /^__Host-fitpod-admin-browser-refresh=/);
        assert.match(cookie, /; Secure/i);
        assert.match(cookie, /; HttpOnly/i);
      } else assert.equal(cookie, undefined);
      const identity = await fetch(root + '/admin/auth/me', { headers: { Authorization: 'Bearer ' + data.accessToken } });
      assert.equal(identity.status, 200);
      assert.equal((await identity.json()).data.role, 'ADMIN');

      // Invalid input reaches validation only after the Cafe Admin guard accepts the JWT.
      const categories = root + '/cafe/admin/categories';
      assert.equal((await fetch(categories)).status, 401);
      const checked = await postLogin(categories, {
        'Content-Type': 'application/json', Authorization: 'Bearer ' + data.accessToken,
      }, '{}');
      assert.equal(checked.status, 400);
      assert.equal(JSON.parse(checked.text).message, 'Validation failed');
    } finally {
      await server.shutdown();
      for (const task of tasks) {
        assert.equal(task.getStatus(), 'stopped');
        task.destroy();
      }
    }
  }
});
