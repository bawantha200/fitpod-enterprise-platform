const assert = require('node:assert/strict');
const { execFile } = require('node:child_process');
const fs = require('node:fs/promises');
const path = require('node:path');
const { promisify } = require('node:util');
const test = require('node:test');
const { pgBin, startFixtureDatabase } = require('./fixtures/staffSessionPostgres');
const { liveInventory } = require('../src/modules/inventory/repositories/liveInventory');

const exec = promisify(execFile);
const migration = path.join(__dirname, '../database/migrations/20261225_m05_inventory_public.sql');
const preflight = path.join(__dirname, '../database/checks/m05_inventory_public_preflight.sql');
const verify = path.join(__dirname, '../database/checks/m05_inventory_public_verify.sql');
const rollback = path.join(__dirname, '../database/rollbacks/20261225_m05_inventory_public.sql');
const canonicalize = path.join(__dirname, '../database/migrations/20261225_m05_inventory_canonicalize.sql');

async function runPsql(pool, file, variables) {
  const options = pool.options;
  const executable = path.join(pgBin, process.platform === 'win32' ? 'psql.exe' : 'psql');
  const args = ['--no-psqlrc', '--quiet', '--set=ON_ERROR_STOP=on',
    '--host', String(options.host), '--port', String(options.port), '--username', String(options.user),
    '--dbname', String(options.database), '-v', `m05_source_schema=${variables.source ?? 'inventory'}`];
  for (const [key, value] of Object.entries(variables)) {
    if (key !== 'source') args.push('-v', `${key.startsWith('m05_') ? key : 'm05_' + key}=${value}`);
  }
  args.push('--file', file);
  return exec(executable, args, {
    env: { ...process.env, PGPASSWORD: options.password },
    windowsHide: true, maxBuffer: 4 * 1024 * 1024,
  });
}

async function createInventoryFixture(db) {
  await db.query('CREATE EXTENSION IF NOT EXISTS pgcrypto');
  await db.query(`
    CREATE SCHEMA inventory;
    CREATE TABLE inventory.material_categories (name text PRIMARY KEY CHECK (length(trim(name)) BETWEEN 1 AND 100));
    CREATE TABLE inventory.measurement_units (name text PRIMARY KEY CHECK (length(trim(name)) BETWEEN 1 AND 24));
    INSERT INTO inventory.material_categories SELECT 'Category '||n FROM generate_series(1,9) n;
    INSERT INTO inventory.measurement_units VALUES ('g'),('ml'),('pcs');
    CREATE TABLE inventory.raw_materials (
      id text PRIMARY KEY, name text NOT NULL UNIQUE,
      category text NOT NULL REFERENCES inventory.material_categories(name),
      unit text NOT NULL REFERENCES inventory.measurement_units(name) CHECK (unit IN ('g','ml','pcs')),
      unit_cost numeric(12,3) NOT NULL CHECK (unit_cost > 0), supplier text,
      active boolean NOT NULL DEFAULT true, created_at timestamptz DEFAULT now()
    );
    INSERT INTO inventory.raw_materials
      SELECT 'M'||n, 'Material '||n, 'Category '||((n-1)%9+1),
        CASE WHEN n%3=1 THEN 'g' WHEN n%3=2 THEN 'ml' ELSE 'pcs' END,
        n::numeric, CASE WHEN n%2=0 THEN NULL ELSE 'Supplier '||n END, true, NULL::timestamptz
      FROM generate_series(1,13) n;
    CREATE TABLE inventory.stock (
      material_id text PRIMARY KEY REFERENCES inventory.raw_materials(id),
      quantity numeric(12,3) NOT NULL CHECK (quantity >= 0),
      minimum numeric(12,3) NOT NULL CHECK (minimum >= 0)
    );
    INSERT INTO inventory.stock SELECT 'M'||n, (n*10)::numeric, 2 FROM generate_series(1,13) n;
    CREATE TABLE inventory.recipes (id text PRIMARY KEY, name text NOT NULL UNIQUE, category text NOT NULL);
    INSERT INTO inventory.recipes SELECT 'R'||n, 'Recipe '||n, 'Cafe' FROM generate_series(1,5) n;
    CREATE TABLE inventory.recipe_items (
      recipe_id text REFERENCES inventory.recipes(id), material_id text REFERENCES inventory.raw_materials(id),
      quantity numeric(12,3) NOT NULL CHECK (quantity > 0), PRIMARY KEY(recipe_id,material_id)
    );
    INSERT INTO inventory.recipe_items
      SELECT 'R'||r, 'M'||((r+i-1)%13+1), i::numeric
      FROM generate_series(1,5) r CROSS JOIN generate_series(1,3) i;
    CREATE TABLE inventory.movements (
      id integer PRIMARY KEY, material_id text REFERENCES inventory.raw_materials(id),
      kind text NOT NULL CHECK (kind IN ('purchase','adjustment','order','wastage','usage')), reference text NOT NULL,
      occurred_at timestamp without time zone NOT NULL,
      quantity numeric(12,3) NOT NULL CHECK ((kind IN ('purchase','adjustment') AND quantity > 0) OR (kind IN ('order','wastage','usage') AND quantity < 0)),
      detail text NOT NULL, note text, recorded_by text, recorded_unit_cost numeric(12,3) CHECK (recorded_unit_cost > 0)
    );
    INSERT INTO inventory.movements
      SELECT n, 'M'||((n-1)%13+1),
        CASE WHEN n%5=1 THEN 'purchase' WHEN n%5=2 THEN 'adjustment' WHEN n%5=3 THEN 'order' WHEN n%5=4 THEN 'wastage' ELSE 'usage' END,
        'REF'||n, ('2026-12-25 08:00:00'::timestamp + (n||' minutes')::interval),
        CASE WHEN n%5 IN (1,2) THEN 10 ELSE -1 END, 'Detail '||n, CASE WHEN n%2=0 THEN NULL ELSE 'Note '||n END,
        CASE WHEN n%2=0 THEN NULL ELSE 'actor-'||n END, CASE WHEN n%3=0 THEN NULL ELSE 1.25 END
      FROM generate_series(1,30) n;
    CREATE TABLE public.raw_materials (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(), name text NOT NULL UNIQUE,
      unit text NOT NULL CHECK (unit IN ('g','ml','pcs')),
      current_quantity numeric(12,3) NOT NULL DEFAULT 0 CHECK (current_quantity >= 0),
      minimum_quantity numeric(12,3) NOT NULL DEFAULT 0 CHECK (minimum_quantity >= 0),
      is_active boolean NOT NULL DEFAULT true, created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now(), deleted_at timestamptz
    );
    CREATE TABLE public.cafe_categories (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(), name text NOT NULL UNIQUE,
      description text, sort_order integer NOT NULL DEFAULT 0, is_active boolean NOT NULL DEFAULT true,
      created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
    );
    INSERT INTO public.cafe_categories(name) VALUES ('Cafe');
    CREATE TABLE public.cafe_items (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(), category_id uuid NOT NULL REFERENCES public.cafe_categories(id),
      category text NOT NULL, name text NOT NULL, description text, selling_price numeric(12,2) NOT NULL DEFAULT 0 CHECK (selling_price >= 0),
      image_url text, is_available boolean NOT NULL DEFAULT true,
      deleted_at timestamptz, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
    );
    INSERT INTO public.cafe_items(category_id,category,name)
      SELECT c.id, c.name, CASE WHEN n=1 THEN 'Recipe 1' ELSE 'Cafe item '||n END
      FROM public.cafe_categories c CROSS JOIN generate_series(1,13) n;
    CREATE TABLE public.recipe_items (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(), cafe_item_id uuid NOT NULL REFERENCES public.cafe_items(id),
      raw_material_id uuid NOT NULL REFERENCES public.raw_materials(id), quantity_required numeric(12,3) NOT NULL CHECK(quantity_required > 0),
      UNIQUE(cafe_item_id, raw_material_id)
    );
    CREATE TABLE public.raw_material_purchases (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(), raw_material_id uuid REFERENCES public.raw_materials(id)
    );
    CREATE TABLE public.raw_material_waste (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(), raw_material_id uuid REFERENCES public.raw_materials(id)
    );
  `);
}

async function runMigration(pool) {
  return runPsql(pool, migration, {
    target: 'disposable', approval: 'disposable:m05-public-migration', source: 'inventory',
  });
}

async function runCanonicalize(pool) {
  return runPsql(pool, canonicalize, {
    target: 'disposable', approval: 'disposable:m05-inventory-canonicalize',
    candidate_approval: 'disposable:m05-cafe-candidate', zero_price_approval: 'disposable:m05-zero-price', source: 'inventory',
  });
}

async function snapshotSource(db) {
  const tables = {
    material_categories: 'name',
    measurement_units: 'name',
    raw_materials: 'id, name, category, unit, unit_cost, supplier, active, created_at',
    stock: 'material_id, quantity, minimum',
    recipes: 'id, name, category',
    recipe_items: 'recipe_id, material_id, quantity',
    movements: 'id, material_id, kind, reference, occurred_at, quantity, detail, note, recorded_by, recorded_unit_cost',
  };
  const snapshot = {};
  for (const [table, columns] of Object.entries(tables)) {
    const orderBy = ['material_categories', 'measurement_units'].includes(table) ? 'name'
      : table === 'stock' ? 'material_id'
      : table === 'recipe_items' ? 'recipe_id, source_row.material_id'
        : 'id';
    const { rows: [row] } = await db.query(
      `SELECT jsonb_agg(to_jsonb(source_row) ORDER BY source_row.${orderBy}) AS rows
       FROM (SELECT ${columns} FROM inventory.${table}) source_row`,
    );
    snapshot[table] = row.rows;
  }
  return snapshot;
}

test('actual psql preflight, target guard, migration, verification and successful rollback', { skip: !pgBin }, async t => {
  const pool = await startFixtureDatabase(t, { initialize: createInventoryFixture });
  const sourceBefore = await snapshotSource(pool);
  const preflightResult = await runPsql(pool, preflight, {
    target: 'disposable', approval: 'disposable:m05-preflight', source: 'inventory',
  });
  assert.match(preflightResult.stdout, /source_counts/);
  assert.match(preflightResult.stdout, /destination_contract/);
  await assert.rejects(
    runPsql(pool, preflight, { target: 'production', approval: 'fitpod_db:br-green-sunset-ao1gag58:m05-preflight', source: 'inventory' }),
    error => /target|approval|mismatch/i.test(error.stderr + error.stdout),
  );
  await assert.rejects(
    runPsql(pool, migration, { target: 'production', approval: 'fitpod_db:br-green-sunset-ao1gag58:m05-public-migration', source: 'inventory' }),
    error => /target|approval|mismatch/i.test(error.stderr + error.stdout),
  );
  await runMigration(pool);
  await assert.rejects(
    runPsql(pool, verify, { target: 'production', approval: 'fitpod_db:br-green-sunset-ao1gag58:m05-verify', source: 'inventory' }),
    error => /target|approval|mismatch/i.test(error.stderr + error.stdout),
  );
  const verificationResult = await runPsql(pool, verify, {
    target: 'disposable', approval: 'disposable:m05-verify', source: 'inventory',
  });
  assert.match(verificationResult.stdout, /m05_public_verification/);
  await assert.rejects(
    runPsql(pool, rollback, { target: 'production', approval: 'fitpod_db:br-green-sunset-ao1gag58:m05-public-rollback', source: 'inventory' }),
    error => /target|approval|mismatch/i.test(error.stderr + error.stdout),
  );
  await runPsql(pool, rollback, {
    target: 'disposable', approval: 'disposable:m05-public-rollback', source: 'inventory',
  });
  const { rows: [state] } = await pool.query(`SELECT
    (SELECT count(*) FROM inventory.raw_materials) AS source_materials,
    (SELECT count(*) FROM inventory.movements) AS source_movements,
    (SELECT count(*) FROM public.raw_materials) AS public_materials,
    (SELECT count(*) FROM public.recipe_items) AS public_recipe_items,
    (SELECT count(*) FROM public.raw_material_purchases) AS public_purchases,
    (SELECT count(*) FROM public.raw_material_waste) AS public_waste,
    to_regclass('public.cafe_items') IS NOT NULL AS cafe_items_preserved,
    to_regclass('public.m05_inventory_material_categories') IS NULL
      AND to_regclass('public.m05_inventory_measurement_units') IS NULL
      AND to_regclass('public.m05_inventory_material_map') IS NULL
      AND to_regclass('public.m05_inventory_recipes') IS NULL
      AND to_regclass('public.m05_inventory_recipe_items') IS NULL
      AND to_regclass('public.m05_inventory_movements') IS NULL
      AND to_regclass('public.m05_inventory_recipe_cafe_candidates') IS NULL
      AND to_regclass('public.m05_inventory_migration') IS NULL AS projections_removed`);
  assert.deepEqual(state, {
    source_materials: '13', source_movements: '30', public_materials: '0', public_recipe_items: '0',
    public_purchases: '0', public_waste: '0', cafe_items_preserved: true, projections_removed: true,
  });
  assert.deepEqual(await snapshotSource(pool), sourceBefore);
});

test('actual psql canonicalization links all M05 recipes into public.recipe_items', { skip: !pgBin }, async t => {
  const pool = await startFixtureDatabase(t, { initialize: createInventoryFixture });
  await runMigration(pool);
  await assert.rejects(
    runPsql(pool, canonicalize, {
      target: 'production', approval: 'fitpod_db:br-green-sunset-ao1gag58:m05-inventory-canonicalize',
      candidate_approval: 'fitpod_db:br-green-sunset-ao1gag58:m05-cafe-candidate', zero_price_approval: 'fitpod_db:br-green-sunset-ao1gag58:m05-zero-price', source: 'inventory',
    }),
    error => /target|approval|mismatch/i.test(error.stderr + error.stdout),
  );
  await runCanonicalize(pool);
  const { rows: [state] } = await pool.query(`SELECT
    (SELECT count(*) FROM public.recipe_items) AS canonical_ingredients,
    (SELECT count(*) FROM public.cafe_items WHERE name LIKE 'Recipe %' AND is_available=false) AS unavailable_imports,
    (SELECT count(*) FROM public.inventory_recipe_cafe_candidates WHERE approved) AS approved_candidates,
    to_regclass('public.inventory_material_map') IS NOT NULL AS concise_map,
    to_regclass('public.inventory_movements') IS NOT NULL AS concise_movements,
    to_regclass('public.inventory_recipe_items_backup') IS NOT NULL AS backup_items,
    to_regclass('public.m05_inventory_material_map') IS NULL AS old_map_gone`);
  assert.deepEqual(state, {
    canonical_ingredients: '15', unavailable_imports: '4', approved_candidates: '1',
    concise_map: true, concise_movements: true, backup_items: true, old_map_gone: true,
  });
  const live = await liveInventory(pool, 'stock', ['inventory.stock.read', 'inventory.movements.read']);
  assert.equal(live.data.materials.length, 13);
  assert.equal(live.data.movements.length, 30);
});

test('actual psql rollback rejects downstream changes', { skip: !pgBin }, async t => {
  const pool = await startFixtureDatabase(t, { initialize: createInventoryFixture });
  await runMigration(pool);
  await pool.query(`INSERT INTO public.recipe_items (cafe_item_id,raw_material_id,quantity_required)
    SELECT c.id,m.id,1 FROM public.cafe_items c CROSS JOIN public.raw_materials m LIMIT 1`);
  await assert.rejects(
    runPsql(pool, rollback, { target: 'disposable', approval: 'disposable:m05-public-rollback', source: 'inventory' }),
    error => /downstream|changed|rollback/i.test(error.stderr + error.stdout),
  );
  const { rows: [state] } = await pool.query(`SELECT count(*) AS recipe_items,
    to_regclass('public.m05_inventory_material_map') IS NOT NULL AS projection_preserved
    FROM public.recipe_items`);
  assert.equal(state.recipe_items, '1');
  assert.equal(state.projection_preserved, true);
});

test('migration rejects a source relationship with a missing lookup mapping', { skip: !pgBin }, async t => {
  const pool = await startFixtureDatabase(t, { initialize: async db => {
    await createInventoryFixture(db);
    await db.query('ALTER TABLE inventory.raw_materials DROP CONSTRAINT raw_materials_category_fkey');
    await db.query("UPDATE inventory.raw_materials SET category='Missing category' WHERE id='M1'");
  }});
  await assert.rejects(runMigration(pool), /relationship|source|contract/i);
});

test('rollback rejects changed source evidence before deleting projections', { skip: !pgBin }, async t => {
  const pool = await startFixtureDatabase(t, { initialize: createInventoryFixture });
  await runMigration(pool);
  await pool.query("UPDATE inventory.raw_materials SET supplier='changed' WHERE id='M1'");
  await assert.rejects(
    runPsql(pool, rollback, { target: 'disposable', approval: 'disposable:m05-public-rollback', source: 'inventory' }),
    error => /changed|rollback/i.test(error.stderr + error.stdout),
  );
});

test('migration rejects numeric precision that would be lossy', { skip: !pgBin }, async t => {
  const pool = await startFixtureDatabase(t, { initialize: async db => {
    await createInventoryFixture(db);
    await db.query('ALTER TABLE inventory.raw_materials ALTER COLUMN unit_cost TYPE numeric');
    await db.query("UPDATE inventory.raw_materials SET unit_cost=1.2345 WHERE id='M1'");
  }});
  await assert.rejects(runMigration(pool), /precision|lossy|numeric/i);
});

test('M05 authenticated canonical entries and restricted runtime', {skip:!pgBin}, async t => {
  const {randomUUID} = require('node:crypto');
  const {once} = require('node:events');
  const express = require('express');
  const {startOperationalStaffFixture} = require('./fixtures/operationalStaffFixture');
  const {createOperationalStaffRouter} = require('../src/modules/staff/routes/operationalStaffRoutes');
  const {saveLiveInventory} = require('../src/modules/inventory/repositories/saveLiveInventory');
  let runtime;
  t.after(()=>runtime?.end());
  const staff = await startOperationalStaffFixture(t,{management:true});
  const pool = await startFixtureDatabase(t,{initialize:createInventoryFixture});
  await runMigration(pool);
  await runCanonicalize(pool);
  const sql = (dir,name) => fs.readFile(path.join(__dirname,'../database',dir,'20261230_m05_'+name+'.sql'),'utf8');
  const password = randomUUID();
  await pool.query(`CREATE ROLE fitpod_shared_runtime LOGIN PASSWORD '${password}'`);
  await pool.query(`CREATE TABLE public.permissions(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),code text UNIQUE,
    module text,display_name text,description text,is_active boolean DEFAULT true,is_operationally_assignable boolean);
    CREATE TABLE public.role_permissions(role_id uuid,permission_id uuid REFERENCES public.permissions(id))`);
  const review = await sql('checks','review');
  const fingerprints = async () => (await pool.query(review)).flatMap(result=>result.rows.filter(row=>row.relation));
  const before = await fingerprints();
  assert.equal(before.length,8);
  for (const dir of ['migrations','rollbacks','migrations']) {
    for (const name of ['runtime','export']) await pool.query(await sql(dir,name));
    assert.deepEqual(await fingerprints(),before);
  }
  runtime = new (require('pg').Pool)({...pool.options, user:'fitpod_shared_runtime', password});
  assert.equal((await runtime.query('SELECT current_user')).rows[0].current_user,'fitpod_shared_runtime');
  for (const query of ['DELETE FROM public.inventory_movements WHERE false',
    'UPDATE public.cafe_items SET is_available=true WHERE false','DELETE FROM public.recipe_items WHERE false',
    'SELECT * FROM inventory.raw_materials']) await assert.rejects(runtime.query(query),{code:'42501'});
  await staff.pool.query(`INSERT INTO public.staff_roles(staff_profile_id,role_id)
    SELECT p.id,r.id FROM public.staff_profiles p CROSS JOIN public.roles r
    WHERE p.user_id=$1 AND r.code='INVENTORY_OPERATOR'`,[staff.ids.editor]);
  const app = express();
  const server = app.listen(0,'127.0.0.1');
  await once(server,'listening');
  t.after(()=>new Promise(resolve=>server.close(resolve)));
  const origin = 'http://localhost:'+server.address().port;
  app.use('/api/staff',createOperationalStaffRouter({pool:staff.pool,origin,
    readInventory:(page,permissions,offset)=>liveInventory(runtime,page,permissions,offset),
    saveInventory:(action,body,actor)=>saveLiveInventory(runtime,action,body,actor).catch(e=>{t.diagnostic(e.message);throw e;})}));
  async function request(route,body,cookie) {
    const res = await fetch(origin+'/api/staff/'+route,{method:body?'POST':'GET',
      headers:{origin,'X-FitPod-Operational-Staff':'v1','Content-Type':'application/json',...(cookie?{cookie}:{})},
      body:JSON.stringify(body)});
    return {status:res.status,data:(await res.json()).data,cookie:res.headers.get('set-cookie')?.split(';')[0]};
  }
  const login = async name => (await request('auth/login',{email:staff.emails[name],password:staff.password})).cookie;
  const editor = await login('editor');
  const reader = await login('reader');
  assert.ok(editor && reader);
  const post = async (action,body,status=200,cookie=editor) => {
    const result = await request('inventory/entries/'+action,body,cookie);
    assert.equal(result.status,status,action+': '+result.status);
    return result.data;
  };
  const get = async page => {
    const result = await request('inventory/samples/'+page,undefined,editor);
    assert.equal(result.status,200,page);
    return result.data;
  };
  for (const key of [...Object.keys(require('../src/modules/inventory/repositories/entryValidation').required),'purchases']) {
    await post(key,{},401,null);
    await post(key,{},403,reader);
    await post(key,{},400);
  }
  await post('categories',{name:'Powders'});
  await post('units',{name:'scoop'});
  await post('units',{name:'SCOOP'},409);
  const form = {name:'Protein',unit:'scoop',category:'Powders',supplier:'Farm',stock:10,minStock:1,unitCost:2};
  const {id} = await post('materials',form);
  await post('updateMaterial',{...form,id,minStock:3});
  await post('setActive',{id,active:false});
  const recipe = {name:'Protein shake',ingredients:[{materialId:id,qty:1}]};
  await post('recipes',recipe,409);
  await post('setActive',{id,active:true});
  const restock = {id,requestId:randomUUID(),qty:10,unitCost:4,supplier:'Farm'};
  await post('restock',restock);
  await post('restock',restock,409);
  const material = async () => (await get('materials')).materials.find(m=>m.id===id);
  assert.equal((await material()).unitCost,3);
  assert.equal((await material()).minStock,3);
  const saved = await post('recipes',recipe);
  await post('recipes',recipe,409);
  recipe.ingredients[0].qty=2;
  await post('updateRecipe',{...recipe,id:saved.id});
  const usage = {...recipe,id:saved.id,servings:2,requestId:randomUUID()};
  await post('usage',usage);
  await post('usage',usage,409);
  assert.equal((await material()).stock,16);
  const other = (await get('materials')).materials.find(m=>m.id!==id).id;
  const receipt = {supplier:'Farm',date:new Date().toLocaleDateString('sv-SE',{timeZone:'Asia/Colombo'}),
    invoice:'B7',lines:[{materialId:id,qty:4,unitCost:3},{materialId:other,qty:1,unitCost:6}]};
  const race = async (action,body) => {
    const pair = await Promise.all([1,2].map(()=>request('inventory/entries/'+action,{...body,requestId:randomUUID()},editor)));
    assert.deepEqual(pair.map(r=>r.status).sort(),[200,409]);
  };
  await race('purchases',receipt);
  assert.equal((await material()).stock,20);
  await post('purchases',{...receipt,requestId:randomUUID(),invoice:'bad',
    lines:[receipt.lines[0],{materialId:'ffffffff-ffff-ffff-ffff-ffffffffffff',qty:1,unitCost:2}]},409);
  assert.equal((await material()).stock,20);
  const waste = {materialId:id,qty:1,reason:'Spilled',requestId:randomUUID()};
  await post('wastage',waste);
  await post('wastage',waste,409);
  await race('wastage',{...waste,qty:18});
  assert.equal((await material()).stock,1);
  await post('usage',{...usage,requestId:randomUUID()},409);
  const reports = await get('reports');
  assert.equal(reports.allowExport,undefined);
  const authorize = async () => (await request('inventory/reports/export',undefined,editor)).status;
  assert.equal(await authorize(),403);
  await staff.pool.query(`INSERT INTO public.role_permissions(role_id,permission_id)
    SELECT r.id,p.id FROM public.roles r CROSS JOIN public.permissions p
    WHERE r.code='FIXTURE_EDITOR' AND p.code='operations.inventory_reports.export'`);
  assert.equal(await authorize(),200);
  assert.equal((await get('reports')).allowExport,true);
  await staff.pool.query(`DELETE FROM public.role_permissions WHERE permission_id IN
    (SELECT id FROM public.permissions WHERE code='operations.inventory_reports.export')`);
  assert.equal(await authorize(),403);
  assert.equal(reports.purchases.find(p=>p.invoice==='B7').total,18);
  assert.equal(reports.wastage.find(m=>m.materialId===id && m.qty===18).cost,54);
  assert.equal(reports.movements.filter(m=>m.materialId===id).reduce((n,m)=>n+m.qty,0),1);
  for (const page of ['overview','stock','alerts','wastage','recipes','purchases']) await get(page);
  const correction = {materialId:id,mode:'increase',qty:2,expectedStock:1,reason:'Found extra stock',
    note:'Stockroom',requestId:randomUUID()};
  await post('adjustStock',correction,401,null);
  await post('adjustStock',correction,403);
  await staff.pool.query(await sql('migrations','adjust'));
  await staff.pool.query(await sql('rollbacks','adjust'));
  await staff.pool.query(await sql('migrations','adjust'));
  await post('adjustStock',correction,403);
  await staff.pool.query(await sql('migrations','adjust_role'));
  await staff.pool.query(await sql('rollbacks','adjust_role'));
  await post('adjustStock',correction,403);
  await staff.pool.query(await sql('migrations','adjust_role'));
  for (const patch of [{qty:0},{qty:-1},{qty:1.1234},{mode:'bad'},{reason:'bad'},{expectedStock:null}]) {
    await post('adjustStock',{...correction,...patch},400);
  }
  const added = await post('adjustStock',correction);
  assert.equal(added.inventory.materials.find(m=>m.id===id).stock,3);
  const log = (await get('stock')).movements.find(m=>m.ref===added.id);
  assert.equal(log.qty,2);
  assert.equal(log.detail,correction.reason);
  assert.equal(log.note,'Stockroom');
  assert.ok(log.by && log.occurredAt);
  const change = (mode,qty,expectedStock) => ({...correction,mode,qty,expectedStock,requestId:randomUUID()});
  await post('adjustStock',change('set',5,1),409);
  await post('adjustStock',change('decrease',4,3),409);
  await post('adjustStock',change('decrease',2,3));
  await post('adjustStock',correction,409);
  assert.equal((await material()).stock,1);
  await race('adjustStock',change('set',0,1));
  assert.equal((await material()).stock,0);
  await post('adjustStock',change('set',1,0));
  const ordersPath = 'inventory/samples/cafe-orders';
  assert.equal((await request(ordersPath,undefined,editor)).status,403);
  await staff.pool.query(`INSERT INTO public.staff_roles(staff_profile_id,role_id)
    SELECT p.id,r.id FROM public.staff_profiles p CROSS JOIN public.roles r
    WHERE p.user_id=$1 AND r.code='CAFE_OPERATOR'`,[staff.ids.editor]);
  await pool.query(`CREATE TABLE cafe_orders(id uuid DEFAULT gen_random_uuid(),order_number bigint,
      order_type text,status text,updated_at timestamptz DEFAULT now());
    CREATE TABLE order_items(id serial,order_id uuid,item_id uuid,item_name text,quantity int);
    CREATE TABLE cafe_order_status_history(order_id uuid,status text,created_at timestamptz DEFAULT now());
    GRANT SELECT ON cafe_orders,order_items,cafe_order_status_history TO fitpod_shared_runtime;
    INSERT INTO cafe_orders(order_number,order_type,status) VALUES
      (101,'WALK_IN','COMPLETED'),(102,'PRE_ORDER','COMPLETED'),(103,'PRE_ORDER','CANCELLED');
    INSERT INTO order_items(order_id,item_name,quantity) SELECT id,'Mint shake',2 FROM cafe_orders;
    INSERT INTO cafe_order_status_history(order_id,status) SELECT id,status FROM cafe_orders`);
  assert.equal((await request(ordersPath+'?offset=-1',undefined,editor)).status,400);
  assert.deepEqual(await get('cafe-orders?offset=2'),[]);
  const completed = await get('cafe-orders');
  assert.deepEqual(completed.map(o=>o.source),['mobile','walk_in']);
  assert.ok(completed.every(o=>o.completedAt && o.items[0].name==='Mint shake' && o.items[0].quantity===2));
  if (process.env.FITPOD_CHROME_BINARY) await t.test('Chrome persists a restock through the Staff UI',async () => {
    const {pathToFileURL} = require('node:url');
    const root = path.resolve(__dirname,'../../web-app');
    const {build} = await import(pathToFileURL(require.resolve('vite',{paths:[root]})).href);
    const bundle = await build({root,configFile:false,envDir:false,logLevel:'error',
      build:{write:false,rollupOptions:{input:path.join(root,'tests/inventoryLive.jsx')}}});
    const script = bundle.output.find(o=>o.isEntry).code;
    app.get('/m05.js',(_req,res)=>res.type('js').send(script));
    app.get('/m05',(_req,res)=>{
      res.set('Set-Cookie',editor+'; Path=/; Secure; HttpOnly; SameSite=Strict');
      res.send('<title>Testing</title><div id="root"></div><script type="module" src="/m05.js"></script>');
    });
    const profile = await fs.mkdtemp(path.join(require('node:os').tmpdir(),'fitpod-m05-browser-'));
    try {
      const {stdout} = await exec(process.env.FITPOD_CHROME_BINARY,['--headless','--disable-background-networking',
        '--no-first-run','--user-data-dir='+profile,'--virtual-time-budget=12000','--dump-dom',origin+'/m05'],
        {windowsHide:true,timeout:45000,maxBuffer:2000000});
      assert.equal(stdout.match(/<title>(.*?)<\/title>/)?.[1],'M05 verified');
      assert.equal((await material()).stock,5);
    } finally {
      await fs.rm(profile,{recursive:true,force:true,maxRetries:5});
    }
  });
});

test('purchase history, weighted cost, duplicates and rollback on temporary tables', {skip:!pgBin}, async t => {
  const {randomUUID} = require('node:crypto');
  const {saveWastage} = require('../src/modules/inventory/repositories/saveWastage');
  const {savePurchase} = require('../src/modules/inventory/repositories/savePurchase');
  const wasteStaff = {name:'Tester',permissions:['waste.record','waste.read','materials.read','stock.read'].map(p=>'inventory.'+p)};
  const staff = {name:'Tester',permissions:['purchases.record','purchases.read','materials.read','stock.read'].map(p=>'inventory.'+p)};
  const line = {materialId:randomUUID(),qty:'2',unitCost:'20.25'};
  const receipt = {requestId:randomUUID(),supplier:'Farm',invoice:'INV-1',date:new Date().toISOString().slice(0,10),lines:[line]};
  let client;
  t.after(()=>client?.release(true));
  const pool = await startFixtureDatabase(t,{initialize:createInventoryFixture});
  await runMigration(pool);
  await runCanonicalize(pool);
  await pool.query('CREATE ROLE fitpod_shared_runtime');
  await pool.query(await fs.readFile(path.join(__dirname,'../database/migrations/20261230_m05_runtime.sql'),'utf8'));
  client = await pool.connect();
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

test('Production-shaped varchar units and restricted Inventory writes survive rollback and reapply', {skip:!pgBin}, async t => {
  const {randomUUID} = require('node:crypto');
  const {saveLiveInventory} = require('../src/modules/inventory/repositories/saveLiveInventory');
  let runtime;
  t.after(()=>runtime?.end());
  const db = await startFixtureDatabase(t,{initialize:createInventoryFixture});
  await runMigration(db);
  await runCanonicalize(db);
  const password = randomUUID();
  await db.query(`ALTER TABLE raw_materials DROP CONSTRAINT raw_materials_unit_check,
      ALTER COLUMN unit TYPE varchar(30);
    ALTER TABLE cafe_items ALTER COLUMN name TYPE varchar(150), ALTER COLUMN category TYPE varchar(100);
    CREATE ROLE fitpod_shared_runtime LOGIN PASSWORD '${password}';
    GRANT SELECT(id,name,unit,is_active,current_quantity,minimum_quantity) ON raw_materials TO fitpod_shared_runtime;
    GRANT SELECT(legacy_id,material_id,source_category,source_unit_cost) ON inventory_material_map TO fitpod_shared_runtime;
    GRANT SELECT(id,material_id,kind,reference,occurred_at,quantity,detail,note,recorded_by,recorded_unit_cost)
      ON inventory_movements TO fitpod_shared_runtime;
    GRANT SELECT ON cafe_items,cafe_categories,recipe_items TO fitpod_shared_runtime;`);
  const ids = [];
  for (const [index,name,unit] of [[1,'Whey protein','g'],[2,'Fresh milk','ml'],[3,'Peanut butter','g'],[4,'Banana','pcs']]) {
    const result = await db.query('UPDATE raw_materials SET name=$1,unit=$2,current_quantity=5 WHERE name=$3 RETURNING id',
      [name,unit,'Material '+index]);
    ids.push(result.rows[0].id);
  }
  const script = suffix => fs.readFile(path.join(__dirname,'../database/proposals',
    '20261231_integration_inventory'+suffix+'.sql'),'utf8');
  runtime = new (require('pg').Pool)({...db.options,user:'fitpod_shared_runtime',password});
  const staff = {name:'Fixture operator',permissions:['stock.read','movements.read','stock.adjust',
    'recipes.create','recipes.read','materials.read','materials.create'].map(code=>'inventory.'+code)};
  const baseline = await liveInventory(runtime,'materials',staff.permissions);
  assert.equal(baseline.status,200);
  assert.equal(baseline.data.materials.find(m=>m.id===ids[3]).supplier,null);
  assert.equal(Object.hasOwn(baseline.data,'units'),false);
  await db.query(await script(''));
  assert.equal((await runtime.query("SELECT count(*)::int AS memberships FROM pg_auth_members WHERE member=current_user::regrole")).rows[0].memberships,0);
  assert.equal((await saveLiveInventory(runtime,'categories',{name:'Fixture supplies'},staff)).status,200);
  assert.equal((await saveLiveInventory(runtime,'units',{name:'cup'},staff)).status,200);
  const material = {name:'Ground oats',category:'Fixture supplies',unit:'cup',stock:3,minStock:1,unitCost:4,supplier:'Fixture supplier'};
  const created = await saveLiveInventory(runtime,'materials',material,staff);
  assert.equal(created.status,200);
  assert.equal((await saveLiveInventory(runtime,'materials',{...material,name:'Missing unit',unit:'unknown'},staff)).status,409);
  const recipe = {name:'Energy drink',ingredients:[20,100,10].map((qty,i)=>({materialId:ids[i],qty:String(qty)}))};
  const saved = await saveLiveInventory(runtime,'recipes',recipe,staff);
  assert.equal(saved.status,200);
  const fresh = await liveInventory(runtime,'recipes',staff.permissions);
  assert.equal(fresh.data.menuItems.find(m=>m.id===saved.data.id).isAvailable,false);
  assert.deepEqual(fresh.data.recipes[saved.data.id].map(x=>x.qty).sort((a,b)=>a-b),[10,20,100]);
  const adjustment = {materialId:ids[3],mode:'increase',qty:'3',expectedStock:5,reason:'Other',note:'nnk',requestId:randomUUID()};
  assert.equal((await saveLiveInventory(runtime,'adjustStock',adjustment,staff)).status,200);
  const stock = await liveInventory(runtime,'stock',staff.permissions);
  assert.equal(stock.data.materials.find(m=>m.id===ids[3]).stock,8);
  assert.equal(stock.data.movements.find(m=>m.ref==='ADJ-'+adjustment.requestId).note,'nnk');
  await assert.rejects(runtime.query('UPDATE public.cafe_items SET is_available=true WHERE false'),{code:'42501'});
  await db.query(await script('_rollback'));
  await assert.rejects(runtime.query('UPDATE public.raw_materials SET current_quantity=10 WHERE false'),{code:'42501'});
  assert.equal((await liveInventory(runtime,'materials',staff.permissions)).data.materials.find(m=>m.id===created.data.id).unit,'cup');
  await db.query(await script(''));
  assert.equal((await liveInventory(runtime,'materials',staff.permissions)).data.materials.find(m=>m.id===created.data.id).supplier,material.supplier);
});

test('stock-only operator permission and restricted grants roll back without changing stock', {skip:!pgBin}, async t => {
  const {startOperationalStaffFixture} = require('./fixtures/operationalStaffFixture');
  const {pool} = await startOperationalStaffFixture(t,{management:true});
  await pool.query(`CREATE ROLE fitpod_shared_runtime;
    CREATE TABLE raw_materials(current_quantity numeric, name text);
    INSERT INTO raw_materials VALUES (5,'Banana');
    CREATE TABLE inventory_movements(legacy_id text,material_id uuid,kind text,reference text,
      occurred_at text,quantity numeric,detail text,note text,recorded_by text,recorded_unit_cost numeric,
      source_occurred_at text,source_schema text,source_table text,source_timezone text);
  `);
  for (const dir of ['migrations','rollbacks','migrations']) {
    await pool.query(await fs.readFile(path.join(__dirname,'../database',dir,'20261230_m05_stock_only.sql'),'utf8'));
    const active = dir==='migrations';
    const {rows:[result]} = await pool.query(`SELECT
      has_column_privilege('fitpod_shared_runtime','raw_materials','current_quantity','UPDATE') AS stock,
      has_column_privilege('fitpod_shared_runtime','raw_materials','name','UPDATE') AS rename,
      has_column_privilege('fitpod_shared_runtime','inventory_movements','quantity','INSERT') AS movement,
      (SELECT current_quantity::int FROM raw_materials) AS balance,
      (SELECT count(*)::int FROM inventory_movements) AS entries,
      (SELECT array_agg(r.code::text) FROM role_permissions rp JOIN roles r ON r.id=rp.role_id
        JOIN permissions p ON p.id=rp.permission_id WHERE p.code='inventory.stock.adjust') AS roles`);
    assert.deepEqual(result,{stock:active,rename:false,movement:active,balance:5,entries:0,roles:active?['INVENTORY_OPERATOR']:null});
  }
});
