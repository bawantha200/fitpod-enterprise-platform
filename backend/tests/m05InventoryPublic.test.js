const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const { liveInventory } = require('../src/modules/inventory/repositories/liveInventory');

function dbFixture() {
  const calls = [];
  return {
    calls,
    async query(sql, params) {
      calls.push({ sql, params });
      assert.doesNotMatch(sql, /m05_demo/);
      if (sql.includes('has_column_privilege')) return { rows: [{ supplier: false, lookups: false }] };
      if (sql.includes('FROM public.raw_materials')) return { rows: [{ id: 'uuid-1', name: 'Flour', category: 'Dry', unit: 'g', active: true, stock: 10, minStock: 2 }] };
      if (sql.includes('FROM public.cafe_items')) return { rows: [{ id: 'cafe-1', name: 'Cafe recipe', categoryId: 'category-1', category: 'Cafe', categoryName: 'Cafe', isAvailable: false }] };
      if (sql.includes('FROM public.recipe_items')) return { rows: [{ itemId: 'cafe-1', materialId: 'uuid-1', qty: 1 }] };
      if (sql.includes('FROM public.inventory_movements')) return { rows: [{ id: 'move-1', materialId: 'uuid-1', type: 'purchase', ref: 'P-1', qty: 4, note: 'Supplier', by: 'staff-1', occurredAt: '2026-12-25 08:00:00', unitCost: null }] };
      assert.fail(`Unexpected live inventory query: ${sql}`);
    },
  };
}

test('live M05 reader denies pages before touching the database', async () => {
  const db = dbFixture();
  assert.equal((await liveInventory(db, 'materials', [])).status, 403);
  assert.equal(db.calls.length, 0);
  assert.equal((await liveInventory(db, 'not-a-page', ['inventory.materials.read'])).status, 404);
});

test('live M05 reader uses public canonical tables and keeps Cafe recipes separate', async () => {
  const db = dbFixture();
  const result = await liveInventory(db, 'recipes', ['inventory.recipes.read', 'inventory.stock.read']);
  assert.equal(result.status, 200);
  assert.equal(result.data.materials[0].id, 'uuid-1');
  assert.equal(result.data.menuItems[0].id, 'cafe-1');
  assert.equal(result.data.menuItems[0].isAvailable, false);
  assert.deepEqual(result.data.recipes, { 'cafe-1': [{ materialId: 'uuid-1', qty: 1 }] });
  assert.deepEqual(result.data.standaloneRecipes, []);
  assert.ok(db.calls.every(({ sql }) => sql.includes('public.')));
});

test('live movement reads preserve actor, note and null historical cost', async () => {
  const db = dbFixture();
  const result = await liveInventory(db, 'stock', ['inventory.stock.read', 'inventory.movements.read']);
  assert.equal(result.status, 200);
  assert.equal(result.data.movements[0].by, 'staff-1');
  assert.equal(result.data.movements[0].note, 'Supplier');
  assert.equal(result.data.movements[0].unitCost, null);
  assert.equal(result.data.movements[0].occurredAt, '2026-12-25 08:00:00');
  assert.equal(result.data.movements[0].date, '2026-12-25');
});

test('explicit export grants survive the Staff session permission filter and still require read access', async () => {
  const {isOperational} = require('../src/modules/staff/services/staffManagementPolicy');
  const grants = ['operations.inventory_reports.read','operations.inventory_reports.export'].filter(isOperational);
  assert.equal((await liveInventory(dbFixture(), 'reports', grants)).data.allowExport, true);
  assert.equal((await liveInventory(dbFixture(), 'reports', ['operations.inventory_reports.export'])).status, 403);
});

test('live reports do not enable export from the read permission alone', async () => {
  const db = dbFixture();
  const result = await liveInventory(db, 'reports', ['operations.inventory_reports.read']);
  assert.equal(result.status, 200);
  assert.equal(result.data.allowExport, undefined);
});

test('prepared migration is guarded and never overwrites Cafe recipe rows', () => {
  const migration = fs.readFileSync(path.join(__dirname, '../database/migrations/20261225_m05_inventory_public.sql'), 'utf8');
  const canonicalize = fs.readFileSync(path.join(__dirname, '../database/migrations/20261225_m05_inventory_canonicalize.sql'), 'utf8');
  const rollback = fs.readFileSync(path.join(__dirname, '../database/rollbacks/20261225_m05_inventory_public.sql'), 'utf8');
  assert.match(migration, /fitpod\.m05_public_approval/);
  assert.match(migration, /fitpod\.m05_source_schema/);
  assert.match(migration, /source_category/);
  assert.match(migration, /recorded_unit_cost/);
  for (const kind of ['purchase', 'adjustment', 'order', 'wastage', 'usage']) assert.match(migration, new RegExp(`'${kind}'`));
  assert.match(migration, /numeric precision would require a lossy narrowing cast/);
  assert.match(migration, /FULL OUTER JOIN/);
  assert.match(migration, /c\.deleted_at IS NULL/);
  assert.doesNotMatch(migration, /category_id|unit_id/);
  assert.match(migration, /m05_inventory_recipe_cafe_candidates/);
  assert.doesNotMatch(migration, /INSERT\s+INTO\s+public\.recipe_items/i);
  assert.doesNotMatch(migration, /DROP\s+TABLE\s+public\.raw_materials/i);
  assert.match(rollback, /downstream rows|actual rows/);
  assert.match(rollback, /m05-public-rollback/);
  assert.match(canonicalize, /public\.recipe_items/);
  assert.match(canonicalize, /inventory_recipe_items_backup/);
  assert.match(canonicalize, /m05_candidate_approval/);
  assert.match(canonicalize, /is_available/);
});
