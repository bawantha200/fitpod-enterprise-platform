'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
process.env.DATABASE_URL ||= 'postgres://fitpod_shared_runtime:password@ep-misty-wind-aop7ebup.c-2.ap-southeast-1.aws.neon.tech/fitpod_db?sslmode=verify-full&channel_binding=require';
const { TARGETS, approvedSharedDatabaseTarget, validateRuntimeTargets, runtimeRoles } = require('../src/config/sharedDatabaseTarget');
const { auditedRuntimeOptions } = require('../src/config/sharedStaffPortal');
const { validateSimpleLanDatabase } = require('../src/shared/db/bookingPools');
const { createAdminWriterPool } = require('../src/shared/db/adminWriterPool');

const url = (role, host) => `postgres://${role}:password@${host}/fitpod_db?sslmode=verify-full&channel_binding=require`;

function settings(name) {
  const target = TARGETS[name];
  const env = { NODE_ENV: 'development', FITPOD_LOCAL_ADMIN: 'true',
    FITPOD_SHARED_DATABASE_TARGET: name === 'releaseQualification' ? 'release-qualification' : name,
    DATABASE_NEON_BRANCH_ID: target.branch, FITPOD_BOOKING_PUBLICATION_BRANCH: target.branch };
  for (const [key, role] of Object.entries(runtimeRoles)) env[key] = url(role, target.host);
  env.FITPOD_SHARED_STAFF_DATABASE_URL = url('fitpod_staff_app', target.host);
  if (name === 'releaseQualification') env.FITPOD_CAFE_DATABASE_URL = url('fitpod_cafe_runtime', target.host);
  return env;
}

test('optional Administrator writer requires a direct verified qualification endpoint', async () => {
  const { EventEmitter } = require('node:events');
  const key = 'FITPOD_ADMIN_SETUP_DATABASE_URL';
  const env = settings('qualification');
  const direct = url('fitpod_admin_setup_runtime', TARGETS.qualification.host);
  assert.equal(createAdminWriterPool(env), null);
  for (const value of [env.DATABASE_URL, direct.replace('verify-full', 'require'),
    direct.replace('.c-2.', '-pooler.c-2.'), direct.replace(TARGETS.qualification.host, TARGETS.production.host)]) {
    assert.throws(() => createAdminWriterPool({ ...env, [key]: value }), /restricted Administrator qualification login/);
  }
  assert.throws(() => createAdminWriterPool({ ...settings('production'), [key]: url('fitpod_admin_setup_runtime', TARGETS.production.host) }), /explicitly enabled approved target/);
  const productionPool = createAdminWriterPool({
    ...settings('production'), NODE_ENV: 'production', [key]: url('fitpod_admin_setup_runtime', TARGETS.production.host),
    FITPOD_ADMIN_SETUP_PRODUCTION_ENABLED: 'true',
  }, options => Object.assign(new EventEmitter(), { options }));
  assert.equal(productionPool.options.application_name, 'fitpod_admin_setup_runtime');
  assert.throws(() => createAdminWriterPool({
    ...env, [key]: direct, DATABASE_URL: settings('production').DATABASE_URL,
  }), /shared read pool on the same qualification endpoint/);
  const pool = createAdminWriterPool({ ...env, [key]: direct }, options => Object.assign(new EventEmitter(), { options }));
  assert.equal(pool.options.max, 2);
  assert.equal(pool.options.ssl.rejectUnauthorized, true);
  assert.equal(pool.options.enableChannelBinding, true);
  await assert.rejects(pool.options.onConnect({ connection: { stream: { authorized: false } } }), /verified TLS/);
});

test('qualification shared pool leaves connection headroom and retains verified TLS', () => {
  const { spawnSync } = require('node:child_process');
  const db = require.resolve('../src/shared/db/db');
  for (const name of ['production', 'qualification']) {
    const result = spawnSync(process.execPath, ['-e', `
      const pool = require(process.argv[1]);
      console.log(JSON.stringify([pool.options.max, pool.options.ssl.rejectUnauthorized, pool.options.enableChannelBinding]));
    `, db], { env: { ...process.env, ...settings(name) }, encoding: 'utf8' });
    assert.equal(result.status, 0);
    assert.deepEqual(JSON.parse(result.stdout), [name === 'qualification' ? 4 : 10, true, true]);
  }
});

test('all four endpoints agree before startup and reject mixed roles or branch settings', () => {
  for (const name of ['production', 'qualification']) {
    const env = settings(name);
    const other = settings(name === 'production' ? 'qualification' : 'production');
    assert.equal(validateRuntimeTargets(env, { local: true }), TARGETS[name]);
    for (const key of [...Object.keys(runtimeRoles), 'FITPOD_SHARED_STAFF_DATABASE_URL',
      'DATABASE_NEON_BRANCH_ID', 'FITPOD_BOOKING_PUBLICATION_BRANCH']) {
      assert.throws(() => validateRuntimeTargets({ ...env, [key]: other[key] }, { local: true }));
    }
    for (const value of [env.DATABASE_URL.replace('verify-full','require'),
      env.DATABASE_URL.replace('fitpod_shared_runtime','neondb_owner'), env.DATABASE_URL + '&host=localhost']) {
      assert.throws(() => validateRuntimeTargets({ ...env, DATABASE_URL: value }, { local: true }));
    }
    assert.throws(() => validateRuntimeTargets({ ...env, FITPOD_BOOKING_DATABASE_URL: '' }, { local: true }));
  }
  assert.throws(() => validateRuntimeTargets(settings('qualification')));
  assert.throws(() => validateRuntimeTargets({ ...settings('qualification'), NODE_ENV: 'production' }, { local: true }));
  assert.throws(() => validateRuntimeTargets({ DATABASE_URL: settings('qualification').DATABASE_URL }));
});

test('production requires the restricted shared login even without booking settings', () => {
  const env = { ...settings('production'), NODE_ENV: 'production' };
  delete env.FITPOD_BOOKING_DATABASE_URL;
  delete env.FITPOD_BOOKING_PUBLISHER_DATABASE_URL;
  assert.equal(validateRuntimeTargets(env), TARGETS.production);
  assert.throws(() => validateRuntimeTargets({ ...env, DATABASE_NEON_BRANCH_ID: '' }));
  assert.throws(() => validateRuntimeTargets({ ...env, DATABASE_URL: url('neondb_owner', TARGETS.production.host) }));
  assert.throws(() => validateRuntimeTargets({ ...env, FITPOD_SHARED_STAFF_DATABASE_URL: env.DATABASE_URL }));
  assert.throws(() => validateRuntimeTargets({ ...env, DATABASE_URL: env.DATABASE_URL.replace('verify-full', 'require') }),
    error => error.message.startsWith('DATABASE_URL must use the approved direct fitpod_db endpoint')
      && !error.message.includes('password@') && !error.message.includes(env.DATABASE_URL));
});

test('release qualification uses only the five pinned direct runtime connections in local development', () => {
  const env = settings('releaseQualification');
  assert.equal(validateRuntimeTargets(env, { local: true }), TARGETS.releaseQualification);
  assert.throws(() => validateRuntimeTargets(env));
  assert.throws(() => validateRuntimeTargets({ ...env, NODE_ENV: 'production' }, { local: true }));
  assert.throws(() => validateRuntimeTargets({ ...env, FITPOD_CAFE_DATABASE_URL: url('fitpod_cafe_runtime', TARGETS.production.host) }, { local: true }));
  assert.throws(() => validateRuntimeTargets({ ...env, FITPOD_SHARED_STAFF_DATABASE_URL: '' }, { local: true }));
  assert.throws(() => validateRuntimeTargets({ ...env, FITPOD_BOOKING_PUBLICATION_BRANCH: TARGETS.production.branch }, { local: true }));
});

test('release qualification blocks outbound services before connecting', () => {
  const { spawnSync } = require('node:child_process');
  const config = require.resolve('../src/config/releaseQualification');
  const result = spawnSync(process.execPath, ['-e', `
    const assert = require('node:assert/strict');
    const { connect } = require('node:net');
    const target = { host: 'pinned.example.test' };
    require(process.argv[1]).protectReleaseQualification(target);
    for (const options of [
      { host: 'provider.example.test', port: 443 },
      { host: '127.0.0.1', port: 5432 },
      { host: target.host, port: 443 },
      { path: 'qualification-socket' },
    ]) {
      assert.throws(() => connect(options), { code: 'FITPOD_QUALIFICATION_EGRESS_BLOCKED' });
    }
    assert.equal(process.env.PAYHERE_SANDBOX_CHECKOUT_PAUSED, 'true');
    assert.equal(process.env.FITPOD_PASSWORD_RECOVERY, 'false');
    assert.equal(process.env.CHATBOT_ALLOW_CUSTOMER_LIVE_INFERENCE, 'false');
  `, config], { encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
});

test('disposable target admits only loopback test fixtures without shared credentials', () => {
  const env = { FITPOD_SHARED_DATABASE_TARGET: 'disposable', NODE_ENV: 'test',
    DATABASE_URL: 'postgres://fixture:fixture@127.0.0.1:1234/postgres' };
  assert.equal(validateRuntimeTargets(env).branch, null);
  assert.throws(() => validateRuntimeTargets({ ...env, NODE_ENV: 'development' }));
  assert.throws(() => validateRuntimeTargets({ ...env, DATABASE_URL: settings('production').DATABASE_URL }));
  assert.throws(() => validateRuntimeTargets({ ...env, FITPOD_SHARED_STAFF_DATABASE_URL: settings('production').FITPOD_SHARED_STAFF_DATABASE_URL }));
});

test('publication stays closed until the selected target is verified and closes on target changes', t => {
  const policy = require('../src/modules/booking/config/bookingRulesPolicy');
  const original = process.env;
  t.after(() => { process.env = original; policy.setPublicationVerified(null); });
  for (const name of ['production', 'qualification', 'releaseQualification']) {
    process.env = settings(name);
    policy.setPublicationVerified(null);
    assert.equal(policy.publicationEnabled, false);
    policy.setPublicationVerified(TARGETS[name]);
    assert.equal(policy.publicationEnabled, name === 'production');
    process.env.FITPOD_BOOKING_PUBLICATION_BRANCH = 'br-unapproved';
    assert.equal(policy.publicationEnabled, false);
  }
});

test('the qualification guard pin matches the inherited production-only trigger', () => {
  const { qualificationGuardHash } = require('../src/shared/db/bookingPools');
  const fixture = require('node:fs').readFileSync(require.resolve('./fixtures/bookingSharedAcceptance'), 'utf8');
  const productionPredicate = "current_database()='fitpod_db' AND current_setting('neon.branch_id',true)='" + TARGETS.production.branch + "'";
  const body = fixture.replaceAll('\r\n','\n').split('$guard$')[1].trim().replace('${target}', productionPredicate);
  assert.equal(require('node:crypto').createHash('sha256').update(body).digest('hex'), qualificationGuardHash);
});

test('qualification target is explicit, approved, and local-only', () => {
  assert.equal(approvedSharedDatabaseTarget({}).branch, TARGETS.production.branch);
  assert.equal(approvedSharedDatabaseTarget({ FITPOD_SHARED_DATABASE_TARGET: 'qualification', NODE_ENV: 'development', FITPOD_LOCAL_ADMIN: 'true' }).branch, TARGETS.qualification.branch);
  assert.throws(() => approvedSharedDatabaseTarget({ FITPOD_SHARED_DATABASE_TARGET: 'qualification', NODE_ENV: 'production', FITPOD_LOCAL_ADMIN: 'true' }));
  assert.throws(() => approvedSharedDatabaseTarget({ FITPOD_SHARED_DATABASE_TARGET: 'br-dark-waterfall-aos7ndjd', NODE_ENV: 'development', FITPOD_LOCAL_ADMIN: 'true' }));
});

test('shared runtime and booking validation reject mixed targets', () => {
  const env = { FITPOD_SHARED_DATABASE_TARGET: 'qualification', NODE_ENV: 'development', FITPOD_LOCAL_ADMIN: 'true', DATABASE_NEON_BRANCH_ID: TARGETS.qualification.branch, FITPOD_BOOKING_PUBLICATION_BRANCH: TARGETS.qualification.branch };
  env.DATABASE_URL = url('fitpod_shared_runtime', TARGETS.qualification.host);
  env.FITPOD_BOOKING_DATABASE_URL = url('fitpod_booking_v4', TARGETS.qualification.host);
  env.FITPOD_BOOKING_PUBLISHER_DATABASE_URL = url('fitpod_booking_publisher', TARGETS.qualification.host);
  assert.doesNotThrow(() => validateSimpleLanDatabase(env));
  assert.throws(() => auditedRuntimeOptions(env.DATABASE_URL, TARGETS.qualification));
  assert.doesNotThrow(() => auditedRuntimeOptions(url('fitpod_staff_app', TARGETS.qualification.host), TARGETS.qualification));
  assert.throws(() => auditedRuntimeOptions(url('fitpod_shared_runtime', TARGETS.production.host), TARGETS.qualification));
});
