import assert from 'node:assert/strict';
import { mkdtempSync, rmdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import process from 'node:process';
import test from 'node:test';
import { resolveConfig } from 'vite';

test('normal Vite development uses HTTPS and proxies all browser APIs to verified loopback TLS', async t => {
  const directory = mkdtempSync(join(tmpdir(), 'fitpod-vite-tls-config-'));
  const certificate = join(directory, 'certificate.pem');
  writeFileSync(certificate, 'Config test material. The listener is not started.');
  const settings = {
    FITPOD_LOCAL_PROFILE_FILE: join(directory, 'no-profile.json'),
    FITPOD_LOCAL_PROFILE: undefined,
    FITPOD_LOCAL_ADMIN: undefined,
    FITPOD_LOCAL_TLS_CERT: certificate,
    FITPOD_LOCAL_TLS_KEY: certificate,
    FITPOD_LOCAL_TLS_CA: certificate,
    FITPOD_LOCAL_API_TLS_PORT: undefined,
  };
  const prior = Object.fromEntries(Object.keys(settings).map(key => [key, process.env[key]]));
  const previousDirectory = process.cwd();
  for (const [key, value] of Object.entries(settings)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  t.after(() => {
    process.chdir(previousDirectory);
    for (const [key, value] of Object.entries(prior)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    rmSync(certificate);
    rmdirSync(directory);
  });

  const options = { envDir: false, mode: 'development', configFile: join(previousDirectory, 'vite.config.js') };
  process.chdir(directory);
  const local = await resolveConfig(options, 'serve');
  assert.equal(local.server.host, 'localhost');
  assert.equal(local.server.port, 5173);
  assert.equal(local.server.strictPort, true);
  assert.ok(local.server.https.cert);
  assert.equal(local.define['import.meta.env.VITE_ADMIN_AUTH_API_URL'], '"/api"');
  assert.equal(local.define['import.meta.env.VITE_API_URL'], '"/api"');
  const [[pattern, forward]] = Object.entries(local.server.proxy);
  assert.equal(forward.target, 'https://127.0.0.1:5001');
  assert.equal(forward.changeOrigin, false);
  assert.equal(forward.secure, true);
  assert.equal(forward.agent.options.rejectUnauthorized, true);
  assert.ok(forward.agent.options.ca);
  const route = new RegExp(pattern);
  for (const api of ['/api/auth/login', '/api/admin/auth/session', '/api/staff/auth/me', '/api/cafe/menu?include=all']) {
    assert.ok(route.test(api), api);
  }
  for (const page of ['/api-preview', '/admin/login', '/staff/login', '/']) assert.equal(route.test(page), false, page);

  for (const profile of ['usb', 'lan']) {
    process.env.FITPOD_LOCAL_PROFILE = profile;
    const protectedConfig = await resolveConfig(options, 'serve');
    const proxy = Object.values(protectedConfig.server.proxy)[0];
    assert.equal(proxy.target, 'https://127.0.0.1:5106');
    assert.equal(proxy.agent.options.rejectUnauthorized, true);
  }

  const build = await resolveConfig(options, 'build');
  assert.equal(build.server.proxy, undefined);
  assert.equal(build.define?.['import.meta.env.VITE_ADMIN_AUTH_API_URL'], undefined);
  const preview = await resolveConfig(options, 'serve', 'production', 'production', true);
  assert.equal(preview.server.proxy, undefined);
});
