const assert = require('node:assert/strict');
const { test } = require('node:test');
const pool = require('../src/shared/db/db');
const repository = require('../src/modules/cafe/repositories/cafePromotionRepository');

function result(rows = []) { return { rows, rowCount: rows.length }; }

test('promotion lookup serializes redemption attempts with a row lock', async () => {
  const calls = [];
  const client = { query: async (sql, values) => {
    calls.push({ sql: String(sql), values });
    return result([{ id: 'promotion-id', database_now: new Date() }]);
  } };

  await repository.lockPromotionForOrder(client, { promotionId: 'promotion-id' });
  await repository.lockPromotionForOrder(client, { promoCode: 'SAVE10' });

  assert.equal(calls.length, 2);
  assert.ok(calls.every(({ sql }) => /FOR UPDATE/i.test(sql)));
  assert.match(calls[1].sql, /lower\(btrim\(p\.promo_code\)\) = lower\(btrim\(\$1\)\)/i);
});

test('redemption limits count only reserved and redeemed rows', async () => {
  const calls = [];
  const client = { query: async (sql, values) => {
    calls.push({ sql: String(sql), values });
    return result([{ count: 2 }]);
  } };

  assert.equal(await repository.countUsage(client, 'promotion-id'), 2);
  assert.equal(await repository.countUsage(client, 'promotion-id', 'customer-id'), 2);
  assert.equal(calls.length, 2);
  assert.ok(calls.every(({ sql }) => /redemption_state IN \('reserved', 'redeemed'\)/.test(sql)));
  assert.match(calls[1].sql, /customer_id = \$2/);
});

test('acceptance redeems reservations and rejection/cancellation releases both active states', async () => {
  const calls = [];
  const client = { query: async (sql, values) => {
    calls.push({ sql: String(sql), values });
    return result([]);
  } };

  await repository.applyRedemptionStatus(client, 'order-id', 'accepted');
  await repository.applyRedemptionStatus(client, 'order-id', 'rejected');
  await repository.applyRedemptionStatus(client, 'order-id', 'cancelled');

  assert.equal(calls.length, 3);
  assert.match(calls[0].sql, /redemption_state = 'redeemed'/);
  assert.match(calls[0].sql, /redeemed_at = COALESCE\(redeemed_at, now\(\)\)/);
  for (const { sql } of calls.slice(1)) {
    assert.match(sql, /redemption_state = 'released'/);
    assert.match(sql, /redemption_state IN \('reserved', 'redeemed'\)/);
    assert.match(sql, /released_at = COALESCE\(released_at, now\(\)\)/);
  }
});

test('transaction rolls back and releases its client when work fails', async () => {
  const originalConnect = pool.connect;
  const calls = [];
  const client = {
    query: async (sql) => { calls.push(String(sql)); return result([]); },
    release: () => calls.push('RELEASE'),
  };
  pool.connect = async () => client;
  try {
    await assert.rejects(repository.transaction(async () => { throw new Error('fixture failure'); }), /fixture failure/);
    assert.deepEqual(calls, [
      'BEGIN', "SET LOCAL lock_timeout = '3s'", "SET LOCAL statement_timeout = '30s'",
      'ROLLBACK', 'RELEASE',
    ]);
  } finally {
    pool.connect = originalConnect;
  }
});

test('restricted orders serialize by promotion ID and recheck the code without catalog write access', async () => {
  const calls = [];
  const client = { query: async (sql, args) => {
    calls.push({ sql, args });
    return result(calls.length === 1 ? [{ id: 'offer' }] : []);
  } };
  assert.equal(await repository.lockPromotionForOrder(client, { promoCode: 'SAVE' }, true), null);
  assert.equal(calls.length, 3);
  assert.match(calls[1].sql, /pg_advisory_xact_lock/);
  assert.deepEqual(calls[1].args, ['offer']);
  assert.deepEqual(calls[2].args, ['offer', 'SAVE']);
  for (const { sql } of calls) assert.doesNotMatch(sql, /FOR UPDATE|FOR SHARE/i);
});
