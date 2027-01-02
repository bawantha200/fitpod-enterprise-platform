'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { spawnSync } = require('node:child_process');
const { join } = require('node:path');
const { alreadyRunning } = require('../../scripts/customer-test-health.cjs');

test('the installed nodemon entry point works through Node without a command shell', () => {
  const result = spawnSync(process.execPath, [require.resolve('nodemon/bin/nodemon.js'), '--version']);
  assert.equal(result.status, 0);
});

test('test startup rejects conflicting shared acceptance before connecting', () => {
  const result = spawnSync(process.execPath, [join(__dirname, '../scripts/start-development.cjs')], {
    env: { ...process.env, FITPOD_SHARED_DATABASE_TARGET: 'qualification', FITPOD_LOCAL_SHARED_ACCEPTANCE: 'true' },
    encoding: 'utf8',
  });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /Remove FITPOD_LOCAL_SHARED_ACCEPTANCE/);
});

test('reuse only a healthy test listener and fail closed on unexpected responses', async t => {
  let branch = 'br-empty-thunder-aomginpm';
  let statusCode = 200;
  t.mock.method(require('node:https'), 'get', (options, callback) => {
    assert.equal(options.rejectUnauthorized, true);
    assert.equal(options.path, '/api/health');
    const req = new EventEmitter();
    process.nextTick(() => {
      if (!branch) req.emit('error', { code: 'ECONNREFUSED' });
      else callback({ statusCode, headers: { 'x-fitpod-test-branch': branch }, resume() {} });
    });
    return req;
  });
  const env = { FITPOD_LOCAL_TLS_CA: __filename };
  assert.equal(await alreadyRunning(5004, env), true);
  statusCode = 503;
  await assert.rejects(alreadyRunning(5173, env), /health check failed/);
  statusCode = 200;
  branch = 'other';
  await assert.rejects(alreadyRunning(5004, env), /health check failed/);
  branch = null;
  assert.equal(await alreadyRunning(5173, env), false);
});
