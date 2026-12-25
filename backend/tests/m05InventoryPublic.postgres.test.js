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
