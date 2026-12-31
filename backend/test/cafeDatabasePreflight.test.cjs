const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readTarget, preflight } = require('../scripts/cafe-schema-preflight.cjs');

const target = {
  DATABASE_URL: 'postgresql://fixture@ep-primary-fixture.us-east-1.aws.neon.tech/fitpod_dev?sslmode=verify-full',
  DATABASE_NEON_BRANCH_ID: 'br-primary-fixture',
  TEST_DATABASE_URL: 'postgresql://fixture@ep-cafe-development.us-east-1.aws.neon.tech/fitpod_dev?sslmode=verify-full',
  TEST_DATABASE_NEON_BRANCH_ID: 'br-cafe-development',
};

test('Café preflight accepts only the independently declared development identity', () => {
  const result = readTarget(target);
  assert.equal(result.database, 'fitpod_dev');
  assert.equal(result.endpoint, 'ep-cafe-development');
  assert.equal(result.expectedBranch, 'br-cafe-development');
  assert.equal(result.host, 'ep-cafe-development.us-east-1.aws.neon.tech');
  assert.equal(result.options.ssl.rejectUnauthorized, true);
  assert.equal(result.sourceVariable, 'TEST_DATABASE_URL');
});

test('Café preflight requires verify-full and the shared pool enforces certificate verification', () => {
  assert.throws(() => readTarget({ ...target, TEST_DATABASE_URL: target.TEST_DATABASE_URL.replace('?sslmode=verify-full', '') }), { code: 'TARGET_IDENTITY_REJECTED' });
  const result = readTarget(target);
  assert.equal(result.options.ssl.rejectUnauthorized, true);
});

test('Café preflight stops when test target metadata is missing, primary, or uses relaxed TLS', () => {
  const { TEST_DATABASE_URL: _testUrl, ...withoutTestUrl } = target;
  const { TEST_DATABASE_NEON_BRANCH_ID: _testBranch, ...withoutTestBranch } = target;
  assert.throws(() => readTarget(withoutTestUrl), { code: 'TARGET_METADATA_MISSING' });
  assert.throws(() => readTarget(withoutTestBranch), { code: 'TARGET_METADATA_MISSING' });
  assert.throws(() => readTarget({ ...target, TEST_DATABASE_NEON_BRANCH_ID: target.DATABASE_NEON_BRANCH_ID }), { code: 'TARGET_IDENTITY_REJECTED' });
  assert.throws(() => readTarget({ ...target, TEST_DATABASE_URL: target.DATABASE_URL }), { code: 'TARGET_IDENTITY_REJECTED' });
  assert.throws(() => readTarget({ ...target, TEST_DATABASE_URL: target.TEST_DATABASE_URL.replace('verify-full', 'require') }), { code: 'TARGET_IDENTITY_REJECTED' });
  assert.throws(() => readTarget({ ...target, TEST_DATABASE_URL: target.TEST_DATABASE_URL.replace('verify-full', 'disable') }), { code: 'TARGET_IDENTITY_REJECTED' });
  assert.throws(() => readTarget({ ...target, TEST_DATABASE_URL: target.TEST_DATABASE_URL.replace('verify-full', 'verify-ca') }), { code: 'TARGET_IDENTITY_REJECTED' });
  assert.throws(() => readTarget({ ...target, TEST_DATABASE_NEON_BRANCH_ID: 'br-green-sunset-ao1gag58' }), { code: 'TARGET_IDENTITY_REJECTED' });
  assert.throws(() => readTarget({ ...target, TEST_DATABASE_URL: target.TEST_DATABASE_URL.replace('ep-cafe-development', 'ep-misty-wind-aop7ebup') }), { code: 'TARGET_IDENTITY_REJECTED' });
});

test('invalid configured branch or endpoint is rejected before a database pool can be created', async () => {
  for (const invalid of [
    { ...target, TEST_DATABASE_NEON_BRANCH_ID: target.DATABASE_NEON_BRANCH_ID },
    { ...target, TEST_DATABASE_URL: target.DATABASE_URL },
  ]) {
    let poolCreated = false;
    await assert.rejects(async () => {
      const approvedTarget = readTarget(invalid);
      return preflight(approvedTarget, () => { poolCreated = true; throw new Error('unexpected pool creation'); });
    }, { code: 'TARGET_IDENTITY_REJECTED' });
    assert.equal(poolCreated, false);
  }
});

test('Café preflight cross-checks configured host and database pins when present', () => {
  const result = readTarget({ ...target,
    FITPOD_ANDROID_DEV_DB_HOST: 'ep-cafe-development.us-east-1.aws.neon.tech',
    FITPOD_ANDROID_DEV_DB_NAME: 'fitpod_dev',
  });
  assert.equal(result.independentlyConfiguredHost, true);
  assert.equal(result.independentlyConfiguredDatabase, true);
  assert.equal(result.expectedBranch, 'br-cafe-development');
  assert.throws(() => readTarget({ ...target, FITPOD_ANDROID_DEV_DB_HOST: 'wrong.neon.tech' }), { code: 'TARGET_IDENTITY_REJECTED' });
});

test('Café preflight refuses a TLS socket without verified certificate and hostname before issuing SQL', async () => {
  const queries = [];
  let ended = false;
  const client = {
    connection: { stream: { encrypted: true, authorized: false, getProtocol: () => 'TLSv1.3' } },
    async query(sql) { queries.push(sql); return { rows: [] }; },
    release() {},
  };
  await assert.rejects(preflight(readTarget(target), () => ({
    async connect() { return client; },
    async end() { ended = true; },
  })), { code: 'TLS_IDENTITY_FAILED' });
  assert.deepEqual(queries, []);
  assert.equal(ended, true);
});

for (const identityMismatch of [
  { branch_id: 'br-wrong-branch', endpoint_id: 'ep-cafe-development' },
  { branch_id: 'br-cafe-development', endpoint_id: 'ep-wrong-endpoint' },
]) {
  test(`Café preflight stops after identity SELECT for ${identityMismatch.branch_id}/${identityMismatch.endpoint_id}`, async () => {
    const queries = [];
    const client = {
      connection: { stream: { encrypted: true, authorized: true, getProtocol: () => 'TLSv1.3' } },
      async query(sql) {
        queries.push(sql);
        if (/SELECT current_database\(\)/i.test(sql)) return { rows: [{
          database_name: 'fitpod_dev', principal: 'fixture', ...identityMismatch,
          server_address: '127.0.0.1', server_version: 'fixture', is_replica: false,
          transaction_read_only: true, default_read_only: false,
        }] };
        return { rows: [] };
      },
      release() {},
    };
    await assert.rejects(preflight(readTarget(target), () => ({
      async connect() { return client; }, async end() {},
    })), { code: 'CONNECTED_IDENTITY_MISMATCH' });
    assert.equal(queries.filter((sql) => /SELECT current_database\(\)/i.test(sql)).length, 1);
    assert.equal(queries.some((sql) => /information_schema|pg_constraint|pg_indexes|FROM public\./i.test(sql)), false);
    assert.equal(queries.at(-1), 'ROLLBACK');
  });
}
