import assert from 'node:assert/strict';
import process from 'node:process';
import test from 'node:test';
import { resolveConfig } from 'vite';

test('standard Vite startup proxies the Admin API and the Caf? and pod routes when opted in', async t => {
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
  const routes = Object.entries(admin.server.proxy).map(([pattern, forward]) => {
    assert.deepEqual(forward, { target: 'http://127.0.0.1:5000', changeOrigin: false });
    return new RegExp(pattern);
  });
  for (const path of ['/api/admin/auth/session?probe=1', '/api/admin/bookings', '/api/admin/bookings/export.csv?from=2099-01-01', '/api/pods', '/api/cafe/menu', '/api/cafe/categories', '/api/cafe/admin/items', '/api/cafe/admin/categories/id/active']) {
    assert.ok(routes.some(route => route.test(path)), path);
  }
  for (const path of ['/api/auth/login', '/api/cafe/auth/login', '/api/cafe/menu/other', '/api/cafe/admin/items-other', '/api/admin/auth-other', '/api/admin/bookings-other', '/api/pods/one', '/api/health']) {
    assert.equal(routes.some(route => route.test(path)), false, path);
  }

  const build = await resolveConfig(optIn, 'build');
  assert.equal(build.server.proxy, undefined);
  assert.equal(build.define?.['import.meta.env.VITE_ADMIN_AUTH_API_URL'], undefined);
  const preview = await resolveConfig(optIn, 'serve', 'production', 'production', true);
  assert.equal(preview.server.proxy, undefined);
});
