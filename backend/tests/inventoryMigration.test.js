const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { pgBin, startFixtureDatabase } = require('./fixtures/staffSessionPostgres');
const { executeSharedStaffFile, manifest } = require('../scripts/shared-staff-migration.cjs');
const { sampleInventory } = require('../src/modules/inventory/repositories/sampleInventory');

test('isolated inventory migration, rollback and report seeds', { skip: !pgBin }, async t => {
  const pool = await startFixtureDatabase(t, { initialize: async () => {} });
  const db = await pool.connect();
  const run = key => executeSharedStaffFile(db, key, { target:'disposable', checksum:manifest[key].sha256 });
  try {
    await run('inventoryIsolated');
    await run('inventoryIsolatedRollback');
    await run('inventoryIsolated');
    for (const name of ['m05-demo.sql', 'm05-demo-activity.sql']) {
      await db.query(await fs.readFile(path.join(__dirname, '../database/fixtures', name), 'utf8'));
    }
    await assert.rejects(run('inventoryIsolated'), {code:'42P06'});
    await assert.rejects(run('inventoryIsolatedRollback'), /populated inventory/);
    const {data} = await sampleInventory(db, 'reports', ['operations.inventory_reports.read']);
    assert.equal(data.materials.length, 12);
    assert.equal(data.movements.length, 30);
    assert.equal(data.purchases.length, 3);
    assert.equal(data.wastage.length, 3);
    const recipes = await sampleInventory(db, 'recipes', ['inventory.recipes.read']);
    assert.equal(recipes.data.menuItems.length, 5);
  } finally {
    db.release();
  }
});
