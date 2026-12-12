const assert = require('node:assert/strict');
const { createHmac, randomBytes } = require('node:crypto');
const Module = require('node:module');
const net = require('node:net');
const tls = require('node:tls');
const dns = require('node:dns');
const fs = require('node:fs');
const child = require('node:child_process');

function isolate({ loopback = false } = {}) {
  const undo = [];
  const ports = new Set();
  const servers = new Set();
  const stats = { listeners: 0, connections: 0, violations: 0 };
  function install(target, name, make) {
    if (typeof target[name] !== 'function') return;
    const original = target[name];
    target[name] = make(original);
    undo.unshift(() => { target[name] = original; });
  }
  function reject() {
    stats.violations++;
    throw new Error('Qualification isolation boundary blocked an operation');
  }
  for (const name of Object.keys(process.env)) {
    if (/^(?:DATABASE|PG|DOTENV|GOOGLE_|FACEBOOK_|NEON_|BETTER_AUTH_|JWT_|PAYHERE_|EXPO_PUBLIC_)/i.test(name)) delete process.env[name];
  }
  install(process, 'loadEnvFile', () => reject);
  for (const [target, method] of [[fs, 'readFile'], [fs, 'readFileSync'], [fs.promises, 'readFile']]) {
    install(target, method, original => function (file, ...args) {
      if (/(?:^|[\\/])\.env(?:\.[^\\/]*)?$/i.test(String(file))) reject();
      return original.call(this, file, ...args);
    });
  }
  install(Module, '_load', original => function (request, ...args) {
    if (/^(?:pg(?:-native|-pool)?|dotenv|node-cron)(?:$|[\\/])/.test(request)
      || /(?:^|[\\/])(?:app|server|db)(?:\.js)?$|(?:^|[\\/])src[\\/]routes[\\/]/.test(request)) reject();
    return original.call(this, request, ...args);
  });
  install(net.Server.prototype, 'listen', original => function (options, ...args) {
    if (!loopback || options?.host !== '127.0.0.1' || options.port !== 0
      || Object.keys(options).some(key => !['host', 'port'].includes(key))) reject();
    this.once('listening', () => {
      const address = this.address();
      assert.equal(address.address, '127.0.0.1');
      ports.add(address.port);
      servers.add(this);
      stats.listeners++;
      this.once('close', () => { ports.delete(address.port); servers.delete(this); });
    });
    return original.call(this, options, ...args);
  });
  install(net.Socket.prototype, 'connect', original => function (...args) {
    // net.createConnection and the HTTP agent pass Node-normalized options.
    const options = Array.isArray(args[0]) ? args[0][0] : args[0];
    if (!loopback || options?.host !== '127.0.0.1' || !ports.has(Number(options.port))
      || options.path || options.fd !== undefined || options.socket || options.lookup) reject();
    stats.connections++;
    return original.apply(this, args);
  });
  install(tls, 'connect', () => reject);
  install(globalThis, 'fetch', () => reject);
  for (const resolver of [dns, dns.promises, dns.Resolver.prototype, dns.promises.Resolver.prototype]) {
    for (const name of Object.getOwnPropertyNames(resolver)) {
      if (/^(?:lookup|resolve|reverse)/.test(name)) install(resolver, name, () => reject);
    }
  }
  if (loopback) {
    // Node's listener calls dns.lookup even for a numeric bind address. Return
    // the one permitted literal locally without calling any system resolver.
    install(dns, 'lookup', () => (host, options, callback) => {
      if (host !== '127.0.0.1') return reject();
      if (options?.all) return process.nextTick(callback, null, [{ address: host, family: 4 }]);
      return process.nextTick(callback, null, host, 4);
    });
  }
  for (const name of ['spawn', 'spawnSync', 'exec', 'execSync', 'execFile', 'execFileSync', 'fork']) install(child, name, () => reject);
  install(child.ChildProcess.prototype, 'spawn', () => reject);
  return {
    stats,
    finish() {
      for (const restore of undo) restore();
      assert.equal(servers.size, 0, 'all qualification listeners closed');
      assert.equal(stats.violations, 0, 'no blocked operations');
    },
  };
}

const NOW = 1_800_000_000;
const ADMIN_ID = 'abcdef01-2345-4678-9abc-def012345678';
const CAFE_ID = '12345678-abcd-4abc-9def-123456789abc';
const KEY = randomBytes(32);
const OTHER_KEY = randomBytes(32);
const header = { alg: 'HS256', typ: 'JWT' };
const encode = text => Buffer.from(text).toString('base64url');

function claims(overrides) {
  return { userId: ADMIN_ID, userType: 'STAFF', role: 'ADMIN', iss: 'fitpod', aud: 'fitpod-admin',
    purpose: 'staff-access', jti: 'qualification-fixture', iat: NOW - 2, exp: NOW + 60, ...overrides };
}

function compact(payload = claims(), options = {}) {
  const { key = KEY, protectedHeader = header, mac = 'sha256' } = options;
  const json = value => typeof value === 'string' ? value : JSON.stringify(value);
  const input = `${encode(json(protectedHeader))}.${encode(json(payload))}`;
  return `${input}.${mac ? createHmac(mac, key).update(input).digest('base64url') : ''}`;
}

function cafeClaims(overrides) {
  return claims({ userId: CAFE_ID, aud: 'fitpod-cafe', role: 'CAFE_STAFF', ...overrides });
}

function identity(id = ADMIN_ID, role = 'ADMIN') {
  return { id, user_type: 'STAFF', role };
}

function deferred() {
  let resolve;
  const promise = new Promise(complete => { resolve = complete; });
  return { promise, resolve };
}

module.exports = { isolate, NOW, ADMIN_ID, CAFE_ID, KEY, OTHER_KEY, claims, compact, cafeClaims, identity, encode, deferred };
