const test = require('node:test');
const assert = require('node:assert/strict');
const { readDatabaseUrls } = require('./testDatabaseSafety');

const config = {
  DATABASE_URL: 'postgresql://example:example@ep-primary.example.neon.tech/fitpod',
  TEST_DATABASE_URL: 'postgresql://example:example@ep-isolated.example.neon.tech/fitpod?sslmode=verify-full',
  TEST_DATABASE_NEON_BRANCH_ID: 'br-isolated-example',
};

test('isolated test database guard rejects aliases for the primary endpoint', () => {
  const same = config.TEST_DATABASE_URL.replace('ep-isolated', 'ep-primary-pooler');
  assert.throws(() => readDatabaseUrls({ ...config, TEST_DATABASE_URL: same }), /uses the DATABASE_URL endpoint/);
});

test('isolated test database guard requires a known test branch and verified TLS', () => {
  assert.equal(readDatabaseUrls(config).expectedBranchId, config.TEST_DATABASE_NEON_BRANCH_ID);
  assert.throws(() => readDatabaseUrls({ ...config, TEST_DATABASE_NEON_BRANCH_ID: '' }), /Set TEST_DATABASE_NEON_BRANCH_ID/);
  assert.throws(() => readDatabaseUrls({ ...config, DATABASE_NEON_BRANCH_ID: config.TEST_DATABASE_NEON_BRANCH_ID }), /must be different/);
  const pooled = readDatabaseUrls({ ...config, TEST_DATABASE_URL: config.TEST_DATABASE_URL.replace('ep-isolated', 'ep-isolated-pooler') });
  assert.equal(new URL(pooled.testUrl).hostname, new URL(config.TEST_DATABASE_URL).hostname);
  assert.throws(() => readDatabaseUrls({ ...config, TEST_DATABASE_URL: config.TEST_DATABASE_URL.replace('verify-full', 'no-verify') }), /certificate and hostname/);
});
