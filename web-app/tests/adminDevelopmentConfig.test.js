import assert from 'node:assert/strict';
import process from 'node:process';
import test from 'node:test';
import { resolveConfig } from 'vite';

test('standard Vite startup proxies only Admin authentication when opted in', async t => {
  const prior = process.env.FITPOD_LOCAL_ADMIN;
  t.after(() => {
    if (prior === undefined) delete process.env.FITPOD_LOCAL_ADMIN;
    else process.env.FITPOD_LOCAL_ADMIN = prior;
  });
  process.env.FITPOD_LOCAL_ADMIN = 'false';
  const ordinary = await resolveConfig({ envDir: false, mode: 'development' }, 'serve');
  assert.equal(ordinary.server.proxy, undefined);
  assert.equal(ordinary.define?.['import.meta.env.VITE_ADMIN_AUTH_API_URL'], undefined);

  process.env.FITPOD_LOCAL_ADMIN = 'true';
  const optIn = { envDir: false, mode: 'development' };
  const admin = await resolveConfig(optIn, 'serve');
  assert.equal(admin.mode, ordinary.mode);
  assert.equal(admin.server.host, 'localhost');
  assert.equal(admin.server.port, 5173);
  assert.equal(admin.server.strictPort, true);
  assert.equal(admin.define['import.meta.env.VITE_ADMIN_AUTH_API_URL'], '"/api"');
  assert.equal(admin.define['import.meta.env.VITE_API_URL'], undefined);
  const [[pattern, forward]] = Object.entries(admin.server.proxy);
  assert.deepEqual(forward, { target: 'http://127.0.0.1:5000', changeOrigin: false });
  const route = new RegExp(pattern);
  assert.ok(route.test('/api/admin/auth/session?probe=1'));
  for (const path of ['/api/auth/login', '/api/cafe/auth/login', '/api/admin/bookings', '/api/admin/auth-other', '/api/health']) {
    assert.equal(route.test(path), false, path);
  }

  const build = await resolveConfig(optIn, 'build');
  assert.equal(build.server.proxy, undefined);
  assert.equal(build.define?.['import.meta.env.VITE_ADMIN_AUTH_API_URL'], undefined);
  const preview = await resolveConfig(optIn, 'serve', 'production', 'production', true);
  assert.equal(preview.server.proxy, undefined);
});
