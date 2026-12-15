const assert = require('node:assert/strict');
const test = require('node:test');
const { createCorsOptions } = require('../src/config/corsOptions');

const checkOrigin = (options, origin) => new Promise((resolve) => {
  options.origin(origin, (error, allowed) => resolve({ error, allowed }));
});

test('development CORS allows Vite, Expo, and requests without an Origin header', async () => {
  const options = createCorsOptions({ NODE_ENV: 'development' });
  for (const origin of [
    'http://localhost:5173',
    'http://127.0.0.1:5173',
    'http://localhost:8081',
    'http://localhost:19006',
  ]) {
    assert.deepEqual(await checkOrigin(options, origin), { error: null, allowed: true });
  }
  assert.deepEqual(await checkOrigin(options, undefined), { error: null, allowed: true });
  assert.deepEqual(options.methods, ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS']);
  assert.deepEqual(options.allowedHeaders, ['Content-Type', 'Authorization']);
});

test('production CORS accepts only the comma-separated allowlist', async () => {
  const options = createCorsOptions({
    NODE_ENV: 'production',
    CORS_ORIGINS: 'https://fitpod.example/, https://admin.fitpod.example/',
  });
  assert.deepEqual(await checkOrigin(options, 'https://fitpod.example'), { error: null, allowed: true });
  assert.deepEqual(await checkOrigin(options, 'https://admin.fitpod.example'), { error: null, allowed: true });
  assert.deepEqual(await checkOrigin(options, 'http://localhost:5173'), { error: null, allowed: false });
});
