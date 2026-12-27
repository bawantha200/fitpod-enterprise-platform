const test = require('node:test');
const assert = require('node:assert/strict');
const {randomUUID} = require('node:crypto');
const {savePurchase} = require('../src/modules/inventory/repositories/savePurchase');
const {saveWastage} = require('../src/modules/inventory/repositories/saveWastage');
const wasteStaff = {name:'Tester',permissions:['waste.record','waste.read','materials.read','stock.read'].map(p=>'inventory.'+p)};
const staff = {name:'Tester',permissions:['purchases.record','purchases.read','materials.read','stock.read'].map(p=>'inventory.'+p)};
const line = {materialId:randomUUID(),qty:'2',unitCost:'20.25'};
const receipt = {requestId:randomUUID(),supplier:'Farm',invoice:'INV-1',date:new Date().toISOString().slice(0,10),lines:[line]};
test('rejects unauthorized, duplicate material and invalid purchase requests before connecting', async () => {
  assert.equal((await savePurchase(null,'purchases',receipt,{permissions:[]})).status,403);
  for (const patch of [{lines:[line,line]}, {supplier:' '}, {date:'2099-01-01'}, {lines:[{...line,qty:-1}]}]) {
    assert.equal((await savePurchase(null,'purchases',{...receipt,...patch},staff)).status,400);
  }
});

test('purchase history, weighted cost, duplicates and rollback on temporary tables', {skip:process.env.TEST_PURCHASE_TEMP !== '1'}, async t => {
  const pool = require('../src/shared/db/db');
  const client = await pool.connect();
  t.after(async () => {client.release(true); await pool.end();});
  for (const table of ['raw_materials','inventory_material_map','inventory_movements']) {
    await client.query('CREATE TEMP TABLE '+table+' (LIKE public.'+table+' INCLUDING ALL)');
  }
  const db = {connect:async()=>({release(){},query:(sql,args)=>client.query(sql.replaceAll('public.', 'pg_temp.'),args)})};
  const yogurt = randomUUID();
  await client.query("INSERT INTO pg_temp.raw_materials(id,name,unit,current_quantity,minimum_quantity,is_active) VALUES ($1,'Greek yogurt','g',1800,100,true)",[yogurt]);
  await client.query("INSERT INTO pg_temp.inventory_material_map(legacy_id,material_id,source_name,source_category,source_unit,source_unit_cost,source_schema) VALUES ($1,$2,'Greek yogurt','Food','g',0.75,'test')",[yogurt,yogurt]);
  const waste = {materialId:yogurt,requestId:randomUUID(),qty:'500',reason:'Expired',note:''};
  const saved = await saveWastage(db,waste,wasteStaff);
  assert.equal(saved.status,200);
  assert.equal(saved.data.inventory.materials[0].stock,1300);
  assert.equal(saved.data.inventory.materials[0].unitCost,0.75);
  const [entry] = saved.data.inventory.wastage;
  assert.equal(entry.reason,'Expired');
  assert.equal(entry.cost,375);
  assert.equal(entry.qty,500);
  assert.equal((await saveWastage(db,waste,wasteStaff)).status,409);
  assert.equal((await saveWastage(db,{...waste,requestId:randomUUID(),qty:1301},wasteStaff)).status,409);
  assert.equal((await client.query('SELECT current_quantity::float AS stock FROM pg_temp.raw_materials')).rows[0].stock,1300);
  assert.equal((await client.query('SELECT * FROM pg_temp.inventory_movements')).rowCount,1);
  const other = randomUUID();
  for (const id of [line.materialId,other]) {
    await client.query("INSERT INTO pg_temp.raw_materials(id,name,unit,current_quantity,minimum_quantity,is_active) VALUES ($1,$2,'kg',2,2,true)",[id,id]);
    await client.query("INSERT INTO pg_temp.inventory_material_map(legacy_id,material_id,source_name,source_category,source_unit,source_unit_cost,source_schema) VALUES ($1,$2,'Milk','Food','kg',10.25,'test')",[id,id]);
  }
  const save = patch => savePurchase(db,'purchases',{...receipt,...patch},staff);
  const result = await save({lines:[line,{...line,materialId:other}]});
  assert.equal(result.status,200);
  const {materials,purchases} = result.data.inventory;
  assert.equal(materials.find(m=>m.id===other).stock,4);
  assert.equal(materials.find(m=>m.id===other).unitCost,15.25);
  assert.equal(purchases.length,1);
  assert.equal(purchases[0].total,81);
  assert.equal(purchases[0].supplier,'Farm');
  assert.equal(purchases[0].invoice,'INV-1');
  assert.equal((await save({requestId:randomUUID(),invoice:' inv-1 '})).status,409);
  assert.equal((await save({invoice:''})).status,409);
  assert.equal((await save({requestId:randomUUID(),invoice:'',lines:[line,{...line,materialId:randomUUID()}]})).status,409);
  const next = await save({requestId:randomUUID(),invoice:'',lines:[{...line,unitCost:30}]});
  assert.equal(next.data.inventory.materials.find(m=>m.id===line.materialId).stock,6);
  assert.equal(next.data.inventory.purchases.find(p=>p.invoice).total,81);
});
