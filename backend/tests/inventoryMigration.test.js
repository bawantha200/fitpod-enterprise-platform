const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { pgBin, startFixtureDatabase } = require('./fixtures/staffSessionPostgres');
const { executeSharedStaffFile, manifest } = require('../scripts/shared-staff-migration.cjs');
const { writeInventory } = require('../src/modules/inventory/repositories/writeInventory');
const { sampleInventory } = require('../src/modules/inventory/repositories/sampleInventory');

test('isolated inventory migration, rollback and report seeds', { skip: !pgBin }, async t => {
  const pool = await startFixtureDatabase(t, { initialize: async () => {} });
  const db = await pool.connect();
  const run = key => executeSharedStaffFile(db, key, { target:'disposable', checksum:manifest[key].sha256 });
  try {
    await run('inventoryIsolated');
    await run('inventoryIsolatedRollback');
    await run('inventoryIsolated');
    const sql = dir => fs.readFile(path.join(__dirname, '../database', dir,'20261222_staff_inventory_writes.sql'),'utf8');
    await db.query(await sql('migrations'));
    await db.query(await sql('rollbacks'));
    await db.query(await sql('migrations'));
    for (const name of ['m05-demo.sql', 'm05-demo-activity.sql']) {
      await db.query(await fs.readFile(path.join(__dirname, '../database/fixtures', name), 'utf8'));
    }
    await assert.rejects(run('inventoryIsolated'), {code:'42P06'});
    await assert.rejects(run('inventoryIsolatedRollback'), /populated inventory/);
    const usageSql = dir => fs.readFile(path.join(__dirname,'../database',dir,'20261222_staff_inventory_usage.sql'),'utf8');
    await db.query(await usageSql('migrations'));
    await db.query(await usageSql('rollbacks'));
    await db.query(await usageSql('migrations'));
    const apply = async (dir, name) => db.query(await fs.readFile(
      path.join(__dirname, '../database', dir, '20261223_staff_inventory_' + name + '.sql'), 'utf8'));
    await apply('migrations', 'material_actions');
    await apply('migrations', 'rename');
    await apply('rollbacks', 'rename');
    await apply('migrations', 'rename');
    const {data} = await sampleInventory(db, 'reports', ['operations.inventory_reports.read']);
    assert.equal(data.materials.length, 12);
    assert.equal(data.movements.length, 30);
    assert.equal(data.purchases.length, 3);
    assert.equal(data.wastage.length, 3);
    const recipes = await sampleInventory(db, 'recipes', ['inventory.recipes.read']);
    assert.equal(recipes.data.menuItems.length, 5);
    const permissions = ['materials.create','materials.read','stock.read','waste.read','waste.record',
      'recipes.create','recipes.update','recipes.read','movements.read'].map(p => 'inventory.'+p);
    const write = (action, body) => writeInventory(pool,action,body,{name:'Tester',permissions});
    assert.equal((await write('units',{name:'scoop'})).status,200);
    assert.equal((await write('units',{name:'SCOOP'})).status,409);
    assert.equal((await write('categories',{name:'Powders'})).status,200);
    const form = {name:'Test milk',unit:'scoop',stock:10,minStock:2,category:'Powders',unitCost:2,supplier:'Farm'};
    const result = await write('materials', form);
    assert.equal(result.status,200);
    const materialId = result.data.id;
    assert.equal(result.data.inventory.materials[0].id,materialId);
    assert.ok(result.data.inventory.materials[0].createdDate);
    assert.ok(result.data.inventory.units.includes('scoop'));
    assert.equal((await write('materials',form)).status,409);
    const waste = {materialId,qty:6,reason:'Expired',note:'Test'};
    const concurrent = await Promise.all([write('wastage',waste),write('wastage',waste)]);
    assert.deepEqual(concurrent.map(r => r.status).sort(),[200,409]);
    const updated = concurrent.find(r => r.status === 200).data.inventory;
    assert.equal(updated.materials.find(m => m.id === materialId).stock,4);
    assert.equal(updated.wastage[0].note,'Test');
    const recipe = {name:'Test shake',ingredients:[{materialId,qty:1}]};
    const {data:{id}} = await write('recipes',recipe);
    const changed = await write('updateRecipe',{id,name:'New shake',ingredients:[{materialId,qty:2}]});
    assert.equal(changed.data.inventory.recipes[id][0].qty,2);
    assert.equal((await write('updateRecipe',{id,name:'Fail',ingredients:[{materialId:'missing',qty:1}]})).status,409);
    const refreshed = await sampleInventory(db,'recipes',permissions);
    assert.equal(refreshed.data.recipes[id][0].qty,2);
    assert.equal(refreshed.data.menuItems.find(m => m.id === id).name,'New shake');
    const batch = {id,servings:1,requestId:require('node:crypto').randomUUID(),ingredients:[{materialId,qty:2}]};
    assert.equal((await write('usage',{...batch,servings:3})).status,409);
    const used = await write('usage',batch);
    assert.equal(used.status,200);
    assert.equal(used.data.inventory.materials.find(m=>m.id===materialId).stock,2);
    assert.equal((await write('usage',batch)).status,409);
    const report = await sampleInventory(db,'reports',['operations.inventory_reports.read']);
    assert.equal(report.data.materials.find(m=>m.id===materialId).stock,2);
    assert.equal(report.data.movements.filter(m=>m.type==='usage').length,1);
  } finally {
    db.release();
  }
});
