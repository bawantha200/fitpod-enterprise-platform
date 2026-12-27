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
    assert.match(sql, /FROM inventory\./);
    assert.doesNotMatch(sql, /public\.|unit_cost|inventory\.stock/);
    return { rows: sql.includes('FROM inventory.recipes')
      ? [{ id: 'R', name: 'Shake', ingredients: [{ materialId: 'M', qty: 2 }] }]
      : [{ id: 'M' }] };
  } };
  const { data } = await sampleInventory(db, 'recipes', ['inventory.recipes.read']);
  assert.deepEqual(data.recipes.R, [{ materialId: 'M', qty: 2 }]);
  assert.equal(data.menuItems[0].name, 'Shake');
});

test('wastage entry gets material costs and stock only with corresponding access', async () => {
  const grants = ['inventory.waste.read', 'inventory.waste.record', 'inventory.materials.read', 'inventory.stock.read'];
  for (const permissions of [grants, ['inventory.waste.read']]) {
    const queries = [];
    await sampleInventory({query: async sql => {queries.push(sql); return {rows:[]};}}, 'wastage', permissions);
    assert.equal(queries[0].includes('unit_cost'), permissions === grants);
    assert.equal(queries[0].includes('inventory.stock'), permissions === grants);
  }
});
