const assert = require('node:assert/strict');
const test = require('node:test');
const { Pool } = require('pg');

process.env.DATABASE_URL = 'postgresql://fixture:fixture@127.0.0.1:1/fixture';
const { TARGETS } = require('../src/config/sharedDatabaseTarget');
const { BoundClient } = require('../src/shared/db/boundClient');
const { connectCafe, closeBookingPools } = require('../src/shared/db/bookingPools');
const cafePool = require('../src/modules/cafe/repositories/cafePool');

function cafeUrl(target, role = 'fitpod_cafe_runtime') {
  return `postgresql://${role}:fixture@${target.host}/fitpod_db?sslmode=verify-full&channel_binding=require`;
}

test('Cafe adapter fails closed when the dedicated login is missing, wrong, or unsafe', async t => {
  t.after(closeBookingPools);
  process.env.NODE_ENV = 'production';
  process.env.FITPOD_SHARED_DATABASE_TARGET = 'production';
  delete process.env.FITPOD_CAFE_DATABASE_URL;
  assert.equal(typeof connectCafe, 'function');
  assert.equal(cafePool.connect, connectCafe);

  const release = t.mock.fn();
  const connect = t.mock.method(Pool.prototype, 'connect', async () => ({
    query: async () => ({ rows: [{ safe: false }] }),
    release,
  }));
  await assert.rejects(cafePool.query('SELECT 1'), /Restricted Cafe runtime unavailable/);
  for (const url of [cafeUrl(TARGETS.qualification), cafeUrl(TARGETS.production, 'neondb_owner'),
    cafeUrl(TARGETS.production, 'fitpod_shared_runtime'), cafeUrl(TARGETS.production).replace('verify-full', 'require')]) {
    process.env.FITPOD_CAFE_DATABASE_URL = url;
    await assert.rejects(cafePool.connect(), /Invalid restricted booking endpoint/);
  }
  assert.equal(connect.mock.callCount(), 0);

  process.env.FITPOD_CAFE_DATABASE_URL = cafeUrl(TARGETS.production);
  await assert.rejects(cafePool.connect(), /Unsafe Cafe runtime/);
  assert.deepEqual(release.mock.calls.map(call => call.arguments), [[true]]);
});

test('Cafe queries use verified TLS and the dedicated role on each approved branch', async t => {
  t.after(closeBookingPools);
  let target;
  const release = t.mock.fn();
  t.mock.method(Pool.prototype, 'connect', async function () {
    assert.equal(this.options.Client, BoundClient);
    assert.equal(this.options.enableChannelBinding, true);
    assert.equal(this.options.ssl.rejectUnauthorized, true);
    assert.equal(new URL(this.options.connectionString).username, 'fitpod_cafe_runtime');
    return { release, async query(sql, params) {
      if (sql === 'SELECT 1') return { rows: [{ result: 1 }] };
      assert.deepEqual(params, [target.branch]);
      for (const guard of ['fitpod_cafe_runtime', 'pg_auth_members', 'public.payments',
        'public.wallets', 'public.wallet_transactions']) assert.ok(sql.includes(guard));
      return { rows: [{ safe: true }] };
    } };
  });

  for (const [name, approved] of Object.entries(TARGETS)) {
    target = approved;
    process.env.NODE_ENV = name === 'production' ? 'production' : 'development';
    process.env.FITPOD_LOCAL_ADMIN = 'true';
    process.env.FITPOD_SHARED_DATABASE_TARGET = name;
    process.env.FITPOD_CAFE_DATABASE_URL = cafeUrl(target);
    const result = await cafePool.query('SELECT 1');
    assert.deepEqual(result.rows, [{ result: 1 }]);
    await closeBookingPools();
  }
  assert.deepEqual(release.mock.calls.map(call => call.arguments), [[], []]);
});
