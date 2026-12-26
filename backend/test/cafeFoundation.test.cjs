const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { createHash } = require('node:crypto');
const { applyFoundation, checksum } = require('../scripts/cafe-foundation-migration.cjs');

test('M04 SQL remains pinned independently of Staff history', () => {
  const sql = fs.readFileSync(require.resolve('../migrations/20261222_cafe_order_foundation_shared.sql'));
  assert.equal(createHash('sha256').update(sql).digest('hex'), checksum);
  assert.doesNotMatch(sql.toString(), /fitpod_staff_schema_history|UPDATE public.payments/i);
});

test('M04 rejects a wrong checksum or missing recovery evidence before touching the database', async () => {
  const input = { branch: 'br-green-sunset-ao1gag58',
    approval: 'fitpod_db:production:cafe-foundation', expected: checksum, verify: async () => {} };
  await assert.rejects(applyFoundation(null, { ...input, expected: '0'.repeat(64) }), /checksum/);
  await assert.rejects(applyFoundation(null, input), /recovery/);
  await assert.rejects(applyFoundation(null, { ...input, approval: '' }), /approval/);
});
