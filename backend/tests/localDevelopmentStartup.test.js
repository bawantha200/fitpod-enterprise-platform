const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { readLocalDevelopmentProfile } = require('../../scripts/read-local-development-profile.cjs');
const { selectLan, lanEndpoints, localSubnet } = require('../../scripts/lan-development.cjs');
const { localTlsPaths } = require('../../scripts/local-tls-paths.cjs');

test('localhost TLS resolves the Windows helper installation and respects explicit paths', () => {
  const root = path.resolve('mock-local-app-data');
  const env = { LOCALAPPDATA: root };
  const installed = path.join(root, 'FitPod', 'local-https');
  const defaults = localTlsPaths({});
  const files = new Set(['localhost.pem', 'localhost-key.pem', 'ca.pem'].map(name => path.join(installed, name)));
  const resolve = settings => localTlsPaths(settings, file => files.has(file));
  assert.deepEqual(Object.values(resolve(env)), [...files]);
  assert.deepEqual(resolve({ ...env, FITPOD_LOCAL_TLS_CERT: 'custom-cert',
    FITPOD_LOCAL_TLS_KEY: 'custom-key', FITPOD_LOCAL_TLS_CA: 'custom-ca' }),
  { cert: 'custom-cert', key: 'custom-key', ca: 'custom-ca' });
  files.add(defaults.cert);
  assert.deepEqual(resolve(env), defaults);
  files.delete(defaults.cert);
  files.delete(path.join(installed, 'ca.pem'));
  assert.deepEqual(resolve(env), defaults);
});

test('LAN is a process override and preserves the explicit USB profile', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'fitpod-profile-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const file = path.join(root, 'startup.json');
  const config = { selectedProfile: 'usb', bundlePath: 'approved.clixml' };
  fs.writeFileSync(file, JSON.stringify(config));
  const lan = readLocalDevelopmentProfile({ file, env: {}, override: 'lan' });
  assert.equal(lan.lan, true);
  assert.equal(lan.simpleLan, true);
  assert.equal(readLocalDevelopmentProfile({ file, env: {}, override: 'lan-secure' }).simpleLan, false);
  assert.equal(lan.usb, false);
  assert.equal(readLocalDevelopmentProfile({ env: { LOCALAPPDATA: root } }).selectedProfile, null);
  assert.equal(readLocalDevelopmentProfile({ file, env: {} }).usb, true);
  assert.equal(readLocalDevelopmentProfile({ file, env: { FITPOD_LOCAL_PROFILE: 'lan' } }).lan, true);
  assert.throws(() => readLocalDevelopmentProfile({ file, env: { FITPOD_LOCAL_PROFILE: 'typo' } }));
  assert.throws(() => readLocalDevelopmentProfile({ file, env: { NODE_ENV: 'production' }, override: 'lan' }));
});

test('both LAN profiles follow DHCP and the simple listener accepts only its subnet', () => {
  for (const address of ['10.1.2.4', '192.168.7.12']) {
    const adapter = { address, cidr: address + '/24' };
    const simple = lanEndpoints(adapter, true);
    assert.equal(simple.metro, `http://${address}:8098`);
    assert.equal(simple.api, `http://${address}:5105/api`);
    assert.equal(simple.key, undefined);
    assert.equal(lanEndpoints(adapter, false).api, `https://${address}:5105/api`);
    const allowed = localSubnet(adapter);
    assert.ok(allowed(address));
    assert.ok(allowed(address.replace(/\.\d+$/, '.78')));
    assert.equal(allowed('192.168.9.1'), false);
    assert.equal(allowed('8.8.8.8'), false);
  }
  assert.throws(() => lanEndpoints({ address: '1.2.3.4' }, true));
});

test('Simple LAN rejects unapproved database roles, endpoints and branch settings', t => {
  const path = require.resolve('../src/shared/db/db');
  const previous = require.cache[path];
  require.cache[path] = { exports: {} };
  t.after(() => {
    if (previous) require.cache[path] = previous;
    else delete require.cache[path];
  });
  const { validateSimpleLanDatabase } = require('../src/shared/db/bookingPools');
  const env = {
    DATABASE_URL: 'postgresql://fixture:fixture@localhost:1/test',
    FITPOD_BOOKING_DATABASE_URL: 'postgresql://fixture:fixture@localhost:1/test',
    FITPOD_BOOKING_PUBLISHER_DATABASE_URL: 'postgresql://fixture:fixture@localhost:1/test',
  };
  assert.throws(() => validateSimpleLanDatabase(env), /restricted booking endpoint/);
  assert.throws(() => validateSimpleLanDatabase({}), /restricted development endpoint/);
});

test('LAN selects active private Wi-Fi, rejects virtual links and follows DHCP', () => {
  const address = (value, internal = false) => [{ address: value, family: 'IPv4', internal }];
  const interfaces = {
    WiFi: address('192.168.1.20'), Ethernet: address('10.0.0.4'),
    Public: address('8.8.8.8'), Down: address('10.0.0.5'), Loop: address('10.0.0.6', true),
    Docker: address('172.18.0.1'), VPN: address('10.0.0.7'), Switch: address('10.0.0.8'),
    Invalid: address('192.168.4.999'), IPv6: [{ family: 'IPv6', address: 'fd00::1' }],
  };
  const adapters = Object.keys(interfaces).map(name => ({
    name, wifi: name !== 'Ethernet', up: name !== 'Down', description: name === 'Switch' ? 'Hyper-V' : '',
  }));
  assert.equal(selectLan(interfaces, adapters).address, '192.168.1.20');
  interfaces.WiFi = address('172.31.22.1');
  assert.equal(selectLan(interfaces, adapters).address, '172.31.22.1');
  assert.equal(selectLan(interfaces, adapters, 'Ethernet').address, '10.0.0.4');
  assert.throws(() => selectLan(interfaces, adapters, 'VPN'), /No eligible/);
  interfaces.Other = address('10.0.0.10');
  adapters.push({ name: 'Other', wifi: true, up: true });
  assert.throws(() => selectLan(interfaces, adapters), /FITPOD_LAN_INTERFACE/);
  assert.equal(selectLan(interfaces, adapters, 'Other').address, '10.0.0.10');
  interfaces.Other.push(...address('10.0.0.11'));
  assert.throws(() => selectLan(interfaces, adapters, 'Other'), /multiple private/);
});

test('local profile selection is explicit and never chooses a newest file', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'fitpod-profile-'));
  try {
    fs.writeFileSync(path.join(root, 'runtime-newest.clixml'), 'not a profile');
    const file = path.join(root, 'startup.json');
    fs.writeFileSync(file, JSON.stringify({ version: 1, selectedProfile: 'usb', bundlePath: path.join(root, 'approved.clixml') }));
    const profile = readLocalDevelopmentProfile({ file, env: {} });
    assert.equal(profile.usb, true);
    assert.equal(readLocalDevelopmentProfile({ env: { LOCALAPPDATA: root, XDG_CONFIG_HOME: root } }).usb, false);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('invalid local profile fails closed', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'fitpod-profile-'));
  const file = path.join(root, 'startup.json');
  try {
    fs.writeFileSync(file, '{invalid');
    assert.throws(() => readLocalDevelopmentProfile({ file, env: {} }), /profile is invalid/);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('standard launcher fails closed without approved restricted URLs and ignores Windows profiles', t => {
  const { spawnSync } = require('node:child_process');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'fitpod-env-start-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const legacy = path.join(root, 'FitPod', 'development');
  fs.mkdirSync(legacy, { recursive: true });
  fs.writeFileSync(path.join(legacy, 'startup.json'), '{invalid');
  const run = env => spawnSync(process.execPath, [path.resolve(__dirname, '../scripts/start-development.cjs')], {
    env: {
      ...process.env, LOCALAPPDATA: root, NODE_ENV: 'development',
      FITPOD_LOCAL_PROFILE_FILE: '', FITPOD_LOCAL_PROFILE: '', FITPOD_LOCAL_ADMIN: 'true',
      FITPOD_LOCAL_SHARED_ACCEPTANCE: 'false', PAYHERE_SANDBOX: 'true',
      FITPOD_SHARED_DATABASE_TARGET: 'qualification', DATABASE_URL: '',
      FITPOD_SHARED_STAFF_DATABASE_URL: '', FITPOD_BOOKING_DATABASE_URL: '',
      FITPOD_BOOKING_PUBLISHER_DATABASE_URL: '', ...env,
    },
    encoding: 'utf8', timeout: 15_000,
  });
  const missing = run({});
  assert.equal(missing.status, 1);
  assert.match(missing.stderr, /DATABASE_URL \(fitpod_shared_runtime\)/);
  const owner = run({ DATABASE_URL: 'postgresql://neondb_owner:synthetic-fixture-password@ep-still-mode-ao8uo8z7.c-2.ap-southeast-1.aws.neon.tech/fitpod_db' });
  assert.equal(owner.status, 1);
  assert.match(owner.stderr, /DATABASE_URL \(fitpod_shared_runtime\)/);
  assert.doesNotMatch(owner.stderr + owner.stdout, /fixture-marker/);
});

test('LAN development runs the local nodemon CLI with Node and no shell', t => {
  const child = new (require('node:events').EventEmitter)();
  const spawn = t.mock.method(require('node:child_process'), 'spawn', () => child);
  require('../scripts/start-nodemon.cjs');
  assert.equal(spawn.mock.callCount(), 1);
  const [executable, args, options] = spawn.mock.calls[0].arguments;
  assert.equal(executable, process.execPath);
  assert.deepEqual(args, [require.resolve('nodemon/bin/nodemon.js'), 'src/server.js', '--local-development']);
  assert.equal(options.cwd, path.resolve(__dirname, '..'));
  assert.ok(options.env === process.env);
  assert.equal(options.stdio, 'inherit');
  assert.ok(!options.shell);
});
