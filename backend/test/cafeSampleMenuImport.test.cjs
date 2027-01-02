'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');
const catalogue = require('../src/modules/cafe/data/sampleMenuCatalogue.json');
const { assertVerifiedTlsSocket, formatFailure, validateProductionConnectionIdentity, validateProductionPreviewTarget } = require('../scripts/import-cafe-sample-menu.cjs');
const {
  APPLY_CONFIRMATION, buildImportPlan, parseMode, runImport, validateApplyTarget, validateCatalogue,
  validateCatalogueSchema, validatePinnedTarget,
} = require('../src/modules/cafe/services/cafeSampleMenuImport');

function schemaFixture() {
  const columns = [];
  const add = (table_name, column_name, data_type, udt_name, is_nullable, extra = {}) =>
    columns.push({ table_name, column_name, data_type, udt_name, is_nullable, ...extra });
  for (const table_name of ['cafe_categories', 'cafe_items']) {
    add(table_name, 'id', 'uuid', 'uuid', 'NO', { column_default: 'gen_random_uuid()' });
    add(table_name, 'created_at', 'timestamp with time zone', 'timestamptz', 'NO', { column_default: 'now()' });
    add(table_name, 'updated_at', 'timestamp with time zone', 'timestamptz', 'NO', { column_default: 'now()' });
  }
  add('cafe_categories', 'name', 'character varying', 'varchar', 'NO', { character_maximum_length: 100 });
  add('cafe_categories', 'description', 'text', 'text', 'YES');
  add('cafe_categories', 'is_active', 'boolean', 'bool', 'NO', { column_default: 'true' });
  add('cafe_categories', 'sort_order', 'integer', 'int4', 'NO', { column_default: '0' });
  add('cafe_items', 'category_id', 'uuid', 'uuid', 'YES');
  add('cafe_items', 'category', 'character varying', 'varchar', 'YES', { character_maximum_length: 100 });
  add('cafe_items', 'name', 'character varying', 'varchar', 'NO', { character_maximum_length: 150 });
  add('cafe_items', 'description', 'text', 'text', 'YES');
  add('cafe_items', 'selling_price', 'numeric', 'numeric', 'NO');
  add('cafe_items', 'image_url', 'text', 'text', 'YES');
  add('cafe_items', 'is_available', 'boolean', 'bool', 'NO', { column_default: 'true' });
  add('cafe_items', 'deleted_at', 'timestamp with time zone', 'timestamptz', 'YES');
  return {
    columns,
    constraints: [
      { table_name: 'cafe_categories', constraint_type: 'p', validated: true, definition: 'PRIMARY KEY (id)' },
      { table_name: 'cafe_items', constraint_type: 'p', validated: true, definition: 'PRIMARY KEY (id)' },
      { table_name: 'cafe_items', constraint_type: 'f', validated: true,
        definition: 'FOREIGN KEY (category_id) REFERENCES public.cafe_categories(id) ON DELETE RESTRICT' },
    ],
  };
}

function fakePool({ categories = [], items = [], failOnItemName, readbackMismatch = false, failRollback = false,
  schema = schemaFixture() } = {}) {
  const state = { categories: structuredClone(categories), items: structuredClone(items), statements: [], snapshot: null };
  let categorySequence = 0;
  let itemSequence = 0;
  const client = {
    async query(sql, values = []) {
      const statement = String(sql);
      state.statements.push(statement);
      if (statement.startsWith('BEGIN')) {
        state.snapshot = { categories: structuredClone(state.categories), items: structuredClone(state.items) };
        return { rows: [] };
      }
      if (statement.startsWith('SET LOCAL')) return { rows: [] };
      if (statement.startsWith('LOCK TABLE')) return { rows: [] };
      if (statement.includes('FROM information_schema.columns')) return { rows: structuredClone(schema.columns) };
      if (statement.includes('FROM pg_constraint')) return { rows: structuredClone(schema.constraints) };
      if (statement.startsWith('SELECT id, name, is_active') && statement.includes('WHERE id = ANY')) {
        const rows = state.categories.filter(row => values[0].includes(row.id));
        return { rows: structuredClone(rows) };
      }
      if (statement.startsWith('SELECT id, name, is_active')) return { rows: structuredClone(state.categories) };
      if (statement.startsWith('SELECT id, category_id, category, name, description') && statement.includes('WHERE id = ANY')) {
        let rows = state.items.filter(row => values[0].includes(row.id));
        if (readbackMismatch) rows = rows.map(row => ({ ...row, is_available: false }));
        return { rows: structuredClone(rows) };
      }
      if (statement.startsWith('SELECT id, category_id, category, name, deleted_at')) return { rows: structuredClone(state.items) };
      if (statement.startsWith('INSERT INTO public.cafe_categories')) {
        const row = { id: `category-${++categorySequence}`, name: values[0], description: values[1],
          is_active: values[2], sort_order: values[3] };
        state.categories.push(row);
        return { rows: [row] };
      }
      if (statement.startsWith('INSERT INTO public.cafe_items')) {
        if (values[2] === failOnItemName) throw new Error('simulated item insert failure');
        const row = { id: `item-${++itemSequence}`, category_id: values[0], category: values[1], name: values[2],
          description: values[3], selling_price: values[4], image_url: null, is_available: true, deleted_at: null };
        state.items.push(row);
        return { rows: [row] };
      }
      if (statement === 'COMMIT') { state.snapshot = null; return { rows: [] }; }
      if (statement === 'ROLLBACK') {
        if (failRollback) throw new Error('simulated rollback failure');
        if (state.snapshot) Object.assign(state, state.snapshot);
        state.snapshot = null;
        return { rows: [] };
      }
      throw new Error(`Unexpected importer query: ${statement}`);
    },
    release() {},
  };
  return { state, pool: { connect: async () => client } };
}

test('sample catalogue contains three categories and 12 described integer-LKR items', () => {
  assert.equal(catalogue.categories.length, 3);
  assert.equal(catalogue.items.length, 12);
  assert.deepEqual(validateCatalogue(catalogue), []);
  assert.ok(catalogue.items.every(item => Number.isSafeInteger(item.priceLkr) && item.description.length > 0));
  assert.deepEqual(Object.fromEntries(catalogue.categories.map(category => [category,
    catalogue.items.filter(item => item.category === category).length])), {
    'Coffee & Hot Beverages': 4,
    'Cold Beverages': 4,
    'Sandwiches & Wraps': 4,
  });
});

test('catalogue validation reports required fields, integer LKR prices, and unknown category references', () => {
  const invalid = structuredClone(catalogue);
  invalid.items[0] = { category: 'Unknown', name: '', description: 42, priceLkr: 12.5 };
  const errors = validateCatalogue(invalid).join(' ');
  assert.match(errors, /references a category/);
  assert.match(errors, /needs a name/);
  assert.match(errors, /string description/);
  assert.match(errors, /positive integer/);
});

test('catalogue validation detects duplicate categories and category-scoped item names', () => {
  const duplicate = structuredClone(catalogue);
  duplicate.categories.push(duplicate.categories[0]);
  duplicate.items.push({ ...duplicate.items[0], category: duplicate.categories[0].toLowerCase() });
  assert.ok(validateCatalogue(duplicate).some(error => error.includes('Duplicate catalogue category')));
  assert.ok(validateCatalogue(duplicate).some(error => error.includes('Duplicate catalogue item')));
});

test('existing category and item matches are reported and left unchanged', () => {
  const existingCategory = { id: 'existing-cat', name: catalogue.categories[0], description: 'Manual category description', is_active: true, sort_order: 81 };
  const existingItem = { id: 'existing-item', category_id: existingCategory.id, name: catalogue.items[0].name,
    description: 'Manual description', selling_price: 777, image_url: 'https://images.example.test/manual.webp', is_available: false, deleted_at: null };
  const plan = buildImportPlan(catalogue, [existingCategory], [existingItem]);
  assert.equal(plan.categoriesMatched[0].id, 'existing-cat');
  assert.ok(plan.itemsToSkip.some(item => item.existingId === 'existing-item'));
  assert.equal(existingCategory.description, 'Manual category description');
  assert.equal(existingItem.selling_price, 777);
  assert.equal(existingItem.is_available, false);
  assert.equal(existingItem.image_url, 'https://images.example.test/manual.webp');
});

test('ambiguous existing category or item matches block application instead of choosing a record', () => {
  const category = { id: 'c1', name: catalogue.categories[0], is_active: true };
  const duplicateCategories = buildImportPlan(catalogue, [category, { ...category, id: 'c2' }], []);
  assert.ok(duplicateCategories.errors.some(error => error.includes('Multiple existing categories')));
  const item = { id: 'i1', category_id: 'c1', name: catalogue.items[0].name, deleted_at: null };
  const duplicateItems = buildImportPlan(catalogue, [category], [item, { ...item, id: 'i2' }]);
  assert.ok(duplicateItems.errors.some(error => error.includes('Multiple existing items')));
});

test('matching soft-deleted items are skipped and never recreated', () => {
  const category = { id: 'c1', name: catalogue.categories[0], is_active: true };
  const deleted = { id: 'i1', category_id: 'c1', name: catalogue.items[0].name, deleted_at: '2026-01-01T00:00:00Z' };
  const plan = buildImportPlan(catalogue, [category], [deleted]);
  assert.ok(plan.itemsToSkip.some(item => item.reason.includes('soft-deleted')));
  assert.equal(plan.itemsToCreate.some(item => item.name === catalogue.items[0].name), false);
});

test('existing inactive category is not activated and missing items under it block import', () => {
  const category = { id: 'inactive-cat', name: catalogue.categories[0], is_active: false };
  const plan = buildImportPlan(catalogue, [category], []);
  assert.ok(plan.errors.some(error => error.toLowerCase().includes('category') && error.includes('inactive')));
  assert.equal(category.is_active, false);
});

test('legacy items with matching category text and no category ID block category and item creation', () => {
  const legacy = { id: 'legacy-1', category: catalogue.categories[0], category_id: null,
    name: catalogue.items[0].name, deleted_at: null };
  const plan = buildImportPlan(catalogue, [], [legacy]);
  assert.equal(plan.orphanItems.length, 1);
  assert.ok(plan.errors.some(error => error.includes('Unlinked existing menu items')));
  assert.ok(plan.itemsToSkip.some(item => item.reason.includes('orphan')));
  assert.equal(plan.itemsToCreate.some(item => item.name === legacy.name), false);
});

test('live catalogue read includes category text so matching orphan rows block production apply', async () => {
  const orphan = { id: 'legacy-orphan', category_id: null, category: catalogue.categories[0],
    name: 'Legacy item', deleted_at: null };
  const { pool, state } = fakePool({ items: [orphan] });
  const result = await runImport({ pool, catalogue, apply: true,
    expectedPlan: { categoriesToCreate: 3, itemsToCreate: 12, categoriesMatched: 0, itemsToSkip: 0, duplicates: 0, orphanItems: 0 } });
  assert.ok(state.statements.some(sql => sql.includes('category_id, category, name, deleted_at')));
  assert.equal(result.applyBlocked, true);
  assert.equal(result.orphanItems.length, 1);
  assert.equal(state.statements.some(sql => sql.startsWith('INSERT ')), false);
});

test('catalogue schema validation accepts required contract and rejects missing or incompatible constraints', () => {
  const schema = schemaFixture();
  assert.deepEqual(validateCatalogueSchema(schema, catalogue), []);
  const incompatible = structuredClone(schema);
  incompatible.columns = incompatible.columns.filter(row => !(row.table_name === 'cafe_items' && row.column_name === 'deleted_at'));
  incompatible.constraints = incompatible.constraints.filter(row => row.constraint_type !== 'f');
  const errors = validateCatalogueSchema(incompatible, catalogue).join(' ');
  assert.match(errors, /deleted_at/);
  assert.match(errors, /foreign key/);
});

test('apply refuses an incompatible schema before issuing catalogue inserts', async () => {
  const schema = schemaFixture();
  schema.constraints = schema.constraints.filter(row => row.constraint_type !== 'f');
  const { pool, state } = fakePool({ schema });
  await assert.rejects(runImport({ pool, catalogue, apply: true }), /foreign key/);
  assert.equal(state.statements.some(sql => sql.startsWith('INSERT ')), false);
  assert.equal(state.statements.at(-1), 'ROLLBACK');
});

test('default preview uses a read-only transaction and makes no database writes', async () => {
  const { pool, state } = fakePool();
  const result = await runImport({ pool, catalogue });
  assert.equal(result.dryRun, true);
  assert.equal(result.categoriesToCreate.length, 3);
  assert.equal(result.itemsToCreate.length, 12);
  assert.equal(state.statements[0], 'BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
  assert.equal(state.statements.some(sql => sql.startsWith('INSERT ')), false);
  assert.equal(state.statements.at(-1), 'ROLLBACK');
});

test('apply validates the complete plan before writing and blocks ambiguous database matches', async () => {
  const duplicate = { id: 'existing-cat-1', name: catalogue.categories[0], is_active: true };
  const { pool, state } = fakePool({ categories: [duplicate, { ...duplicate, id: 'existing-cat-2' }] });
  const result = await runImport({ pool, catalogue, apply: true });
  assert.equal(result.applyBlocked, true);
  assert.ok(result.errors.some(error => error.includes('Multiple existing categories')));
  assert.equal(state.statements.some(sql => sql.startsWith('INSERT ')), false);
  assert.equal(state.statements.at(-1), 'ROLLBACK');
});

test('apply imports categories and items atomically and a repeated import creates no duplicates', async () => {
  const { pool, state } = fakePool();
  const first = await runImport({ pool, catalogue, apply: true,
    expectedPlan: { categoriesToCreate: 3, itemsToCreate: 12, categoriesMatched: 0, itemsToSkip: 0, duplicates: 0, orphanItems: 0 } });
  assert.equal(first.createdCategories.length, 3);
  assert.equal(first.createdItems.length, 12);
  assert.equal(first.readbackVerified, true);
  assert.equal(first.expectedPlanMatched, true);
  assert.equal(state.categories.length, 3);
  assert.equal(state.items.length, 12);
  assert.ok(state.categories.every(row => row.is_active === true));
  assert.ok(state.items.every(row => row.is_available === true && row.image_url === null));
  assert.deepEqual(state.items.map(row => Number(row.selling_price)), catalogue.items.map(row => row.priceLkr));
  assert.ok(state.statements.includes("SET LOCAL lock_timeout = '3s'"));
  assert.ok(state.statements.includes("SET LOCAL statement_timeout = '30s'"));
  assert.ok(state.statements.some(sql => sql.startsWith('LOCK TABLE')));
  const second = await runImport({ pool, catalogue });
  assert.equal(second.categoriesToCreate.length, 0);
  assert.equal(second.itemsToCreate.length, 0);
  assert.equal(second.categoriesMatched.length, 3);
  assert.equal(second.itemsToSkip.length, 12);
  assert.equal(state.categories.length, 3);
  assert.equal(state.items.length, 12);
});

test('strict production plan rejects changed live records before inserting anything', async () => {
  const existingCategory = { id: 'existing-cat', name: catalogue.categories[0], is_active: true };
  const { pool, state } = fakePool({ categories: [existingCategory] });
  const result = await runImport({ pool, catalogue, apply: true,
    expectedPlan: { categoriesToCreate: 3, itemsToCreate: 12, categoriesMatched: 0, itemsToSkip: 0, duplicates: 0, orphanItems: 0 } });
  assert.equal(result.applyBlocked, true);
  assert.equal(result.expectedPlanMatched, false);
  assert.ok(result.errors.some(error => error.includes('differs from the reviewed preview')));
  assert.equal(state.statements.some(sql => sql.startsWith('INSERT ')), false);
  assert.equal(state.statements.at(-1), 'ROLLBACK');
});

test('production apply can reuse its already identity-verified client for the write transaction', async () => {
  const { pool, state } = fakePool();
  const verifiedClient = await pool.connect();
  pool.connect = async () => { throw new Error('unexpected second connection'); };
  const result = await runImport({ pool, client: verifiedClient, catalogue, apply: true,
    expectedPlan: { categoriesToCreate: 3, itemsToCreate: 12, categoriesMatched: 0, itemsToSkip: 0, duplicates: 0, orphanItems: 0 } });
  assert.equal(result.readbackVerified, true);
  assert.equal(state.categories.length, 3);
  assert.equal(state.items.length, 12);
  verifiedClient.release();
});

test('post-commit readback verifies active categories and available items without automatic repair', async () => {
  const { pool, state } = fakePool({ readbackMismatch: true });
  await assert.rejects(runImport({ pool, catalogue, apply: true }), error =>
    error.code === 'CAFE_SAMPLE_IMPORT_VERIFICATION_FAILED');
  assert.equal(state.categories.length, 3);
  assert.equal(state.items.length, 12);
  assert.equal(state.statements.includes('COMMIT'), true);
  assert.equal(state.statements.at(-1), 'ROLLBACK');
  assert.ok(state.statements.indexOf('COMMIT') < state.statements.lastIndexOf('ROLLBACK'));
});

test('failed apply rolls back category and item inserts made earlier in the transaction', async () => {
  const { pool, state } = fakePool({ failOnItemName: catalogue.items[1].name });
  await assert.rejects(runImport({ pool, catalogue, apply: true }), /Failed to insert menu item/);
  assert.equal(state.categories.length, 0);
  assert.equal(state.items.length, 0);
  assert.equal(state.statements.at(-1), 'ROLLBACK');
});

test('failed rollback is reported without claiming that inserted records were rolled back', async () => {
  const { pool } = fakePool({ failOnItemName: catalogue.items[1].name, failRollback: true });
  await assert.rejects(runImport({ pool, catalogue, apply: true }), error =>
    error.code === 'CAFE_SAMPLE_IMPORT_ROLLBACK_FAILED');
  const message = formatFailure(Object.assign(new Error('details'), { code: 'CAFE_SAMPLE_IMPORT_ROLLBACK_FAILED' }), true);
  assert.match(message, /rollback could not be confirmed/i);
  assert.doesNotMatch(message, /no records .*committed/i);
});

test('apply requires the explicit command-line flag and valid development target confirmation', () => {
  assert.equal(parseMode([]).apply, false);
  assert.equal(parseMode(['--apply']).apply, true);
  assert.equal(parseMode(['--production-preview']).productionPreview, true);
  assert.throws(() => parseMode(['--production']), /Usage:/);
  assert.throws(() => parseMode(['--production-preview', '--apply']), /Usage:/);
  assert.throws(() => parseMode(['--production-apply']), error => error.code === 'CAFE_PRODUCTION_CONFIRMATION_REQUIRED');
  assert.throws(() => parseMode(['--production-apply', '--confirm=wrong', '--recovery-ready']),
    error => error.code === 'CAFE_PRODUCTION_CONFIRMATION_REQUIRED');
  assert.throws(() => parseMode(['--production-apply', '--confirm=I_APPROVE_CAFE_SAMPLE_CATALOGUE_PRODUCTION_fitpod_db']),
    error => error.code === 'CAFE_PRODUCTION_CONFIRMATION_REQUIRED');
  assert.deepEqual(parseMode(['--production-apply', '--confirm=I_APPROVE_CAFE_SAMPLE_CATALOGUE_PRODUCTION_fitpod_db',
    '--recovery-ready']), { apply: true, productionApply: true });
  assert.throws(() => validateApplyTarget({}, {}), /development mode/);
  const target = { database: 'fitpod_dev', host: 'dev.example.test', expectedBranch: 'br-cafe-dev', endpoint: 'ep-cafe-dev' };
  const environment = {
    NODE_ENV: 'development',
    CAFE_SAMPLE_MENU_IMPORT_EXPECTED_DATABASE: 'fitpod_dev',
    CAFE_SAMPLE_MENU_IMPORT_EXPECTED_HOST: 'dev.example.test',
    CAFE_SAMPLE_MENU_IMPORT_CONFIRM: APPLY_CONFIRMATION,
  };
  const identity = { database_name: 'fitpod_dev', branch_id: 'br-cafe-dev', endpoint_id: 'ep-cafe-dev', is_replica: false };
  assert.doesNotThrow(() => validateApplyTarget(environment, identity, target));
  assert.throws(() => validateApplyTarget({ ...environment, NODE_ENV: 'production' }, identity, target), /development mode/);
  assert.throws(() => validateApplyTarget(environment, { ...identity, database_name: 'other_database' }, target), /identity/);
  assert.throws(() => validateApplyTarget(environment, { ...identity, branch_id: 'br-production' }, target), /identity/);
  assert.throws(() => validateApplyTarget(environment, { ...identity, endpoint_id: 'ep-production' }, target), /identity/);
  assert.throws(() => validateApplyTarget(environment, { ...identity, is_replica: true }, target), /identity/);
  assert.throws(() => validateApplyTarget({ ...environment, CAFE_SAMPLE_MENU_IMPORT_EXPECTED_HOST: 'other.example.test' },
    identity, target), /identity/);
});

test('production preview rejects a local test fixture before any database connection', () => {
  // This test calls only the target validator; it never constructs a Pool or connects.
  const environment = {
    DATABASE_URL: 'postgresql://dummy:synthetic-fixture-password@localhost:5432/cafe_test?sslmode=verify-full',
    DATABASE_NEON_BRANCH_ID: 'br-local-test-fixture',
  };
  assert.throws(() => validateProductionPreviewTarget(environment), /Production target identity was rejected/);
});

test('production preview rejects an unverified or unencrypted TLS socket before identity queries', () => {
  assert.equal(assertVerifiedTlsSocket({ encrypted: true, authorized: true }), true);
  assert.throws(() => assertVerifiedTlsSocket({ encrypted: false, authorized: true }), /TLS identity/);
  assert.throws(() => assertVerifiedTlsSocket({ encrypted: true, authorized: false }), /TLS identity/);
  assert.throws(() => assertVerifiedTlsSocket(undefined), /TLS identity/);
});

test('production preview failures report only a safe stage and never database details', () => {
  const message = formatFailure(Object.assign(new Error('secret-bearing connection detail'), { code: 'ETIMEDOUT' }),
    false, true, 'database-connection');
  assert.match(message, /database-connection/);
  assert.match(message, /ETIMEDOUT/);
  assert.doesNotMatch(message, /secret-bearing|password|postgresql:/i);
  assert.match(message, /No write was attempted/);
});

test('production preview validates live database identity and rejects replicas or mismatches', () => {
  const target = { database: 'fitpod_db' };
  const identity = { database_name: 'fitpod_db', branch_id: 'br-green-sunset-ao1gag58',
    endpoint_id: 'ep-misty-wind-aop7ebup', is_replica: false };
  assert.equal(validateProductionConnectionIdentity(identity, target), true);
  assert.throws(() => validateProductionConnectionIdentity({ ...identity, is_replica: true }, target), /differs/);
  assert.throws(() => validateProductionConnectionIdentity({ ...identity, branch_id: 'br-other' }, target), /differs/);
  assert.throws(() => validateProductionConnectionIdentity({ ...identity, endpoint_id: 'ep-other' }, target), /differs/);
  assert.throws(() => validateProductionConnectionIdentity({ ...identity, database_name: 'other' }, target), /differs/);
});

test('independent non-production host and database pins are mandatory and must match the test target', () => {
  const target = { host: 'approved.example.neon.tech', database: 'fitpod_dev' };
  assert.throws(() => validatePinnedTarget({}, target), /pins are required/);
  assert.throws(() => validatePinnedTarget({ FITPOD_APPROVED_DB_HOST: 'other.example.neon.tech',
    FITPOD_APPROVED_DB_NAME: 'fitpod_dev' }, target), /does not match/);
  assert.doesNotThrow(() => validatePinnedTarget({ FITPOD_APPROVED_DB_HOST: target.host.toUpperCase(),
    FITPOD_APPROVED_DB_NAME: target.database }, target));
});

test('import write failures identify the failed catalogue record without exposing database errors', () => {
  const message = formatFailure(Object.assign(new Error('menu item "Coffee / Espresso".'), {
    code: 'CAFE_SAMPLE_IMPORT_WRITE',
  }), true);
  assert.match(message, /Coffee \/ Espresso/);
  assert.match(message, /rolled back/);
  assert.doesNotMatch(message, /connection string|password|postgresql:|secret/i);
  assert.match(formatFailure(new Error('database detail'), false), /TEST_DATABASE_URL/);
  assert.doesNotMatch(formatFailure(new Error('database detail'), false), /database detail/);
});
