const test = require('node:test');
const assert = require('node:assert/strict');
const { sampleInventory } = require('../src/modules/inventory/repositories/sampleInventory');

test('only the isolated report exposes export controls to readers', async () => {
  const db = {query: async () => ({rows:[]})};
  const grants = ['operations.inventory_reports.read', 'inventory.stock.read'];
  assert.equal((await sampleInventory(db, 'reports', grants)).data.allowExport, true);
  assert.equal((await sampleInventory(db, 'overview', grants)).data.allowExport, undefined);
});

test('sample screens check grants before reading the sample schema', async () => {
  for (const page of ['overview','materials', 'stock', 'recipes','purchases','wastage','alerts','reports']) {
    assert.equal((await sampleInventory(null, page, ['cafe.menu.read'])).status, 403);
  }
  assert.equal((await sampleInventory(null, 'stock', ['inventory.stock.read'])).status, 403);
  assert.equal((await sampleInventory(null, 'unknown', [])).status, 404);
});

test('recipe-only sample access excludes stock levels and costs', async () => {
  const db = { async query(sql) {
    assert.match(sql, /^SELECT/);
    assert.match(sql, /FROM m05_demo\./);
    assert.doesNotMatch(sql, /public\.|unit_cost|m05_demo\.stock/);
    return { rows: sql.includes('FROM m05_demo.recipes')
      ? [{ id: 'R', name: 'Shake', ingredients: [{ materialId: 'M', qty: 2 }] }]
      : [{ id: 'M' }] };
  } };
  const { data } = await sampleInventory(db, 'recipes', ['inventory.recipes.read']);
  assert.deepEqual(data.recipes.R, [{ materialId: 'M', qty: 2 }]);
  assert.equal(data.menuItems[0].name, 'Shake');
});
