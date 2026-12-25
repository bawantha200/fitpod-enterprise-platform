'use strict';

const APPLY_CONFIRMATION = 'I_APPROVE_CAFE_SAMPLE_MENU_IMPORT';
const CATEGORY_TABLE = 'public.cafe_categories';
const ITEM_TABLE = 'public.cafe_items';
const TABLES = ['cafe_categories', 'cafe_items'];
const MAX_CATEGORY_NAME_LENGTH = 100;
const MAX_ITEM_NAME_LENGTH = 150;
const writeFailure = record => Object.assign(new Error(`Failed to insert ${record}.`), { code: 'CAFE_SAMPLE_IMPORT_WRITE' });

const matchKey = value => String(value ?? '').trim().toLocaleLowerCase('en');

function validateCatalogue(catalogue) {
  const errors = [];
  const categories = catalogue?.categories;
  const items = catalogue?.items;
  if (!Array.isArray(categories) || categories.length !== 3) errors.push('Catalogue must contain exactly three categories.');
  if (!Array.isArray(items) || items.length !== 12) errors.push('Catalogue must contain exactly 12 menu items.');
  if (!Array.isArray(categories) || !Array.isArray(items)) return errors;

  const categoryKeys = new Set();
  categories.forEach((category, index) => {
    if (typeof category !== 'string' || !category.trim() || [...category.trim()].length > MAX_CATEGORY_NAME_LENGTH) {
      errors.push(`Category ${index + 1} must have a name of 1 to 100 characters.`);
      return;
    }
    const key = matchKey(category);
    if (categoryKeys.has(key)) errors.push(`Duplicate catalogue category: ${category}.`);
    categoryKeys.add(key);
  });

  const itemKeys = new Set();
  items.forEach((item, index) => {
    const label = `Menu item ${index + 1}`;
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      errors.push(`${label} must be an object.`);
      return;
    }
    if (typeof item.category !== 'string' || !categoryKeys.has(matchKey(item.category))) {
      errors.push(`${label} references a category that is not in the catalogue.`);
    }
    if (typeof item.name !== 'string' || !item.name.trim() || [...item.name.trim()].length > MAX_ITEM_NAME_LENGTH) {
      errors.push(`${label} needs a name of 1 to 150 characters.`);
    }
    if (typeof item.description !== 'string') errors.push(`${label} needs a string description.`);
    if (!Number.isSafeInteger(item.priceLkr) || item.priceLkr < 1 || item.priceLkr > 99999999) {
      errors.push(`${label} priceLkr must be a positive integer within the Café price limit.`);
    }
    if (typeof item.category === 'string' && typeof item.name === 'string') {
      const key = `${matchKey(item.category)}\u0000${matchKey(item.name)}`;
      if (itemKeys.has(key)) errors.push(`Duplicate catalogue item: ${item.category} / ${item.name}.`);
      itemKeys.add(key);
    }
  });
  return errors;
}

function buildImportPlan(catalogue, existingCategories, existingItems) {
  const errors = [];
  const categoryByKey = new Map();
  const categoriesToCreate = [];
  const categoriesMatched = [];
  const duplicates = [];
  const orphanItems = [];

  for (const name of catalogue.categories) {
    const key = matchKey(name);
    const matches = existingItems.filter(row => row.category_id == null && matchKey(row.category) === key);
    for (const item of matches) orphanItems.push({ id: item.id, category: item.category, name: item.name });
    if (matches.length) {
      errors.push(`Unlinked existing menu items use category text ${name}; reconcile them before importing.`);
    }
  }

  for (const name of catalogue.categories) {
    const key = matchKey(name);
    const matches = existingCategories.filter(row => matchKey(row.name) === key);
    if (matches.length > 1) {
      duplicates.push({ type: 'category', name, count: matches.length });
      errors.push(`Multiple existing categories match ${name}; resolve them before importing.`);
      categoryByKey.set(key, { name, ambiguous: true });
    } else if (matches.length === 1) {
      categoryByKey.set(key, { name, id: matches[0].id, isActive: matches[0].is_active === true, existing: matches[0] });
      categoriesMatched.push({ name, id: matches[0].id, isActive: matches[0].is_active === true });
    } else {
      const planned = { name, key, isActive: true, description: null, sortOrder: 0 };
      categoriesToCreate.push(planned);
      categoryByKey.set(key, planned);
    }
  }

  const itemsToCreate = [];
  const itemsToSkip = [];
  for (const item of catalogue.items) {
    const category = categoryByKey.get(matchKey(item.category));
    if (!category || category.ambiguous) {
      itemsToSkip.push({ ...item, reason: 'category match is ambiguous' });
      continue;
    }
    if (orphanItems.some(row => matchKey(row.category) === matchKey(item.category))) {
      itemsToSkip.push({ ...item, reason: 'matching orphan category records require reconciliation' });
      continue;
    }
    if (category.id) {
      const matches = existingItems.filter(row => row.category_id === category.id && matchKey(row.name) === matchKey(item.name));
      if (matches.length > 1) {
        duplicates.push({ type: 'item', category: item.category, name: item.name, count: matches.length });
        errors.push(`Multiple existing items match ${item.category} / ${item.name}; resolve them before importing.`);
        itemsToSkip.push({ ...item, reason: 'multiple existing matches' });
        continue;
      }
      if (matches.length === 1) {
        itemsToSkip.push({ ...item, existingId: matches[0].id,
          reason: matches[0].deleted_at ? 'matching soft-deleted item; left unchanged' : 'matching item; left unchanged' });
        continue;
      }
      if (!category.isActive) {
        errors.push(`Category ${item.category} already exists but is inactive; new items cannot be imported into it.`);
        itemsToSkip.push({ ...item, reason: 'existing category is inactive' });
        continue;
      }
    }
    itemsToCreate.push({ ...item, categoryKey: matchKey(item.category) });
  }

  return { categoriesToCreate, categoriesMatched, itemsToCreate, itemsToSkip, duplicates, orphanItems, errors };
}

async function inspectCatalogueSchema(client) {
  const [columnResult, constraintResult] = await Promise.all([
    client.query(`SELECT table_name, column_name, data_type, udt_name, is_nullable,
                         character_maximum_length, numeric_precision, numeric_scale, column_default
                    FROM information_schema.columns
                   WHERE table_schema = 'public' AND table_name = ANY($1::text[])
                   ORDER BY table_name, ordinal_position`, [TABLES]),
    client.query(`SELECT t.relname AS table_name, c.contype AS constraint_type,
                         c.convalidated AS validated, pg_get_constraintdef(c.oid, true) AS definition
                    FROM pg_constraint c
                    JOIN pg_class t ON t.oid = c.conrelid
                    JOIN pg_namespace n ON n.oid = t.relnamespace
                   WHERE n.nspname = 'public' AND t.relname = ANY($1::text[])
                   ORDER BY t.relname, c.contype`, [TABLES]),
  ]);
  return { columns: columnResult.rows, constraints: constraintResult.rows };
}

function validateCatalogueSchema(schema, catalogue) {
  const errors = [];
  const column = (table, name) => schema.columns.find(row => row.table_name === table && row.column_name === name);
  const requireColumn = (table, name, predicate, message) => {
    const found = column(table, name);
    if (!found || !predicate(found)) errors.push(message);
  };
  const nullable = value => value.is_nullable === 'YES';
  const notNull = value => value.is_nullable === 'NO';
  const uuid = value => value.udt_name === 'uuid';
  const textLike = (minimumLength = 0) => value => value.data_type === 'text'
    || (value.data_type === 'character varying' && (value.character_maximum_length == null || value.character_maximum_length >= minimumLength));
  const timestamp = value => value.data_type === 'timestamp with time zone' || value.data_type === 'timestamp without time zone';
  const idDefault = value => typeof value.column_default === 'string' && /(?:gen_random_uuid|uuid_generate_v4)\s*\(/i.test(value.column_default);
  const categoryNameLength = Math.max(...catalogue.categories.map(value => [...value].length));
  const itemNameLength = Math.max(...catalogue.items.map(value => [...value.name].length));
  const descriptionLength = Math.max(...catalogue.items.map(value => [...value.description].length));

  for (const table of TABLES) {
    requireColumn(table, 'id', value => uuid(value) && notNull(value) && idDefault(value),
      `${table}.id must be a non-null UUID with a UUID-generation default.`);
    const primary = schema.constraints.some(value => value.table_name === table && value.constraint_type === 'p'
      && value.validated && /PRIMARY KEY\s*\(id\)/i.test(value.definition));
    if (!primary) errors.push(`${table}.id must have a validated primary-key constraint.`);
  }

  requireColumn('cafe_categories', 'name', value => textLike(categoryNameLength)(value) && notNull(value),
    'cafe_categories.name must be non-null text or a sufficiently wide varchar.');
  requireColumn('cafe_categories', 'description', value => textLike()(value) && nullable(value),
    'cafe_categories.description must be nullable text or varchar.');
  requireColumn('cafe_categories', 'is_active', value => value.udt_name === 'bool' && notNull(value),
    'cafe_categories.is_active must be a non-null boolean.');
  requireColumn('cafe_categories', 'sort_order', value => value.udt_name === 'int4' && notNull(value),
    'cafe_categories.sort_order must be a non-null integer.');

  requireColumn('cafe_items', 'category_id', uuid, 'cafe_items.category_id must be a UUID column.');
  requireColumn('cafe_items', 'category', textLike(categoryNameLength),
    'cafe_items.category must hold the denormalized category name.');
  requireColumn('cafe_items', 'name', value => textLike(itemNameLength)(value) && notNull(value),
    'cafe_items.name must be non-null text or a sufficiently wide varchar.');
  requireColumn('cafe_items', 'description', textLike(descriptionLength),
    'cafe_items.description must hold the catalogue descriptions.');
  requireColumn('cafe_items', 'selling_price', value => value.data_type === 'numeric',
    'cafe_items.selling_price must be numeric.');
  requireColumn('cafe_items', 'image_url', value => textLike()(value) && nullable(value),
    'cafe_items.image_url must be nullable text or varchar.');
  requireColumn('cafe_items', 'is_available', value => value.udt_name === 'bool' && notNull(value),
    'cafe_items.is_available must be a non-null boolean.');
  requireColumn('cafe_items', 'deleted_at', timestamp,
    'cafe_items.deleted_at must be a timestamp column for safe duplicate matching.');
  for (const [table, field] of [['cafe_categories', 'created_at'], ['cafe_categories', 'updated_at'],
    ['cafe_items', 'created_at'], ['cafe_items', 'updated_at']]) {
    requireColumn(table, field, value => timestamp(value) && value.column_default != null,
      `${table}.${field} must be a timestamp with a database default.`);
  }

  const categoryFk = schema.constraints.some(value => value.table_name === 'cafe_items' && value.constraint_type === 'f'
    && value.validated && /FOREIGN KEY\s*\(category_id\)\s+REFERENCES\s+(?:public\.)?cafe_categories\s*\(id\)/i.test(value.definition)
    && /ON DELETE RESTRICT/i.test(value.definition));
  if (!categoryFk) errors.push('cafe_items.category_id must have a validated foreign key to cafe_categories(id) with ON DELETE RESTRICT.');

  return errors;
}

async function assertCatalogueSchema(client, catalogue) {
  const schema = await inspectCatalogueSchema(client);
  const errors = validateCatalogueSchema(schema, catalogue);
  if (errors.length) throw Object.assign(new Error(errors.join(' ')), { code: 'CAFE_SAMPLE_SCHEMA_MISMATCH' });
  return true;
}

async function readExistingCatalogue(client) {
  const categories = await client.query(
    `SELECT id, name, is_active FROM ${CATEGORY_TABLE} ORDER BY id`
  );
  const items = await client.query(
    `SELECT id, category_id, category, name, deleted_at FROM ${ITEM_TABLE} ORDER BY id`
  );
  return { categories: categories.rows, items: items.rows };
}

async function rollback(client) {
  await client.query('ROLLBACK');
}

async function runImport({ pool, catalogue, apply = false, expectedPlan = null, client: suppliedClient = null }) {
  const validationErrors = validateCatalogue(catalogue);
  if (validationErrors.length) return { dryRun: !apply, errors: validationErrors, categoriesToCreate: [], categoriesMatched: [],
    itemsToCreate: [], itemsToSkip: [], duplicates: [], orphanItems: [], createdCategories: [], createdItems: [] };

  const ownsClient = !suppliedClient;
  const client = suppliedClient || await pool.connect();
  let committed = false;
  try {
    await client.query(apply ? 'BEGIN' : 'BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    await client.query("SET LOCAL lock_timeout = '3s'");
    await client.query("SET LOCAL statement_timeout = '30s'");
    if (apply) {
      await client.query(`LOCK TABLE ${CATEGORY_TABLE}, ${ITEM_TABLE} IN SHARE ROW EXCLUSIVE MODE`);
    }
    await assertCatalogueSchema(client, catalogue);
    const existing = await readExistingCatalogue(client);
    const plan = buildImportPlan(catalogue, existing.categories, existing.items);
    if (apply && expectedPlan) {
      const actual = {
        categoriesToCreate: plan.categoriesToCreate.length,
        itemsToCreate: plan.itemsToCreate.length,
        categoriesMatched: plan.categoriesMatched.length,
        itemsToSkip: plan.itemsToSkip.length,
        duplicates: plan.duplicates.length,
        orphanItems: plan.orphanItems.length,
      };
      if (Object.entries(expectedPlan).some(([key, value]) => actual[key] !== value) || plan.errors.length) {
        await rollback(client);
        return { dryRun: false, applyBlocked: true, ...plan, schemaVerified: true,
          expectedPlanMatched: false, actualPlan: actual, createdCategories: [], createdItems: [],
          errors: [...plan.errors, 'Live production catalogue plan differs from the reviewed preview; no records were written.'] };
      }
    }
    if (!apply || plan.errors.length) {
      await rollback(client);
      return { dryRun: !apply, applyBlocked: apply && plan.errors.length > 0,
        ...plan, schemaVerified: true, createdCategories: [], createdItems: [] };
    }

    const categoryIds = new Map(existing.categories.map(row => [matchKey(row.name), row.id]));
    const categoryNames = new Map(existing.categories.map(row => [matchKey(row.name), row.name]));
    const createdCategories = [];
    const createdCategoryRows = [];
    for (const category of plan.categoriesToCreate) {
      let result;
      try {
        result = await client.query(
          `INSERT INTO ${CATEGORY_TABLE} (name, description, is_active, sort_order)
           VALUES ($1, $2, $3, $4) RETURNING id, name, is_active`,
          [category.name, category.description, category.isActive, category.sortOrder]
        );
      } catch { throw writeFailure(`category "${category.name}"`); }
      const row = result.rows[0];
      if (!row?.id) throw writeFailure(`category "${category.name}"`);
      categoryIds.set(category.key, row.id);
      categoryNames.set(category.key, row.name);
      createdCategories.push(row.name);
      createdCategoryRows.push(row);
    }

    const createdItems = [];
    const createdItemRows = [];
    for (const item of plan.itemsToCreate) {
      const categoryId = categoryIds.get(item.categoryKey);
      const category = categoryNames.get(item.categoryKey);
      if (!categoryId || !category) throw new Error('An imported menu item has no resolved category.');
      let result;
      try {
        result = await client.query(
          `INSERT INTO ${ITEM_TABLE}
             (category_id, category, name, description, selling_price, image_url, is_available)
           VALUES ($1, $2, $3, $4, $5, NULL, TRUE)
           RETURNING id, category_id, category, name, description, selling_price, image_url, is_available`,
          [categoryId, category, item.name.trim(), item.description, item.priceLkr]
        );
      } catch { throw writeFailure(`menu item "${item.category} / ${item.name}"`); }
      if (!result.rows[0]?.id) throw writeFailure(`menu item "${item.category} / ${item.name}"`);
      createdItems.push(result.rows[0].name);
      createdItemRows.push(result.rows[0]);
    }

    await client.query('COMMIT');
    committed = true;
    let readbackTransactionOpen = false;
    try {
      await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
      readbackTransactionOpen = true;
      await client.query("SET LOCAL statement_timeout = '30s'");
      await client.query("SET LOCAL lock_timeout = '3s'");
      const [categoryReadback, itemReadback] = await Promise.all([
        client.query(`SELECT id, name, is_active FROM ${CATEGORY_TABLE} WHERE id = ANY($1::uuid[]) ORDER BY name`,
          [createdCategoryRows.map(row => row.id)]),
        client.query(`SELECT id, category_id, category, name, description, selling_price, image_url, is_available
                        FROM ${ITEM_TABLE} WHERE id = ANY($1::uuid[]) ORDER BY name`,
          [createdItemRows.map(row => row.id)]),
      ]);
      const categoryVerified = categoryReadback.rows.length === createdCategoryRows.length
        && createdCategoryRows.every(created => categoryReadback.rows.some(row => row.id === created.id
          && row.name === created.name && row.is_active === true));
      const itemsVerified = itemReadback.rows.length === createdItemRows.length
        && createdItemRows.every(created => itemReadback.rows.some(row => row.id === created.id
          && row.category_id === created.category_id && row.category === created.category && row.name === created.name
          && row.description === created.description && Number(row.selling_price) === Number(created.selling_price)
          && row.image_url == null && row.is_available === true));
      if (!categoryVerified || !itemsVerified) throw new Error('readback-values-did-not-match');
      await client.query('COMMIT');
      readbackTransactionOpen = false;
    } catch {
      if (readbackTransactionOpen) await rollback(client).catch(() => {});
      readbackTransactionOpen = false;
      throw Object.assign(new Error('Committed Café sample records failed readback verification.'), {
        code: 'CAFE_SAMPLE_IMPORT_VERIFICATION_FAILED',
      });
    }
    return { dryRun: false, schemaVerified: true, readbackVerified: true,
      expectedPlanMatched: expectedPlan ? true : undefined, ...plan, createdCategories, createdItems };
  } catch (error) {
    if (!committed) {
      try {
        await rollback(client);
      } catch {
        throw Object.assign(new Error('Café sample transaction rollback could not be confirmed.'), {
          code: 'CAFE_SAMPLE_IMPORT_ROLLBACK_FAILED',
        });
      }
    }
    throw error;
  } finally {
    if (ownsClient) client.release();
  }
}

function parseMode(args, { productionDatabase = 'fitpod_db' } = {}) {
  if (!Array.isArray(args) || args.length === 0) return { apply: false };
  if (args.length === 1 && args[0] === '--apply') return { apply: true };
  if (args.length === 1 && args[0] === '--production-preview') return { apply: false, productionPreview: true };
  if (args[0] === '--production-apply') {
    const confirmation = `--confirm=I_APPROVE_CAFE_SAMPLE_CATALOGUE_PRODUCTION_${productionDatabase}`;
    if (args.length !== 3 || args[1] !== confirmation || args[2] !== '--recovery-ready') {
      throw Object.assign(new Error('Production apply requires an exact production catalogue confirmation and recovery-readiness acknowledgement.'), {
        code: 'CAFE_PRODUCTION_CONFIRMATION_REQUIRED',
      });
    }
    return { apply: true, productionApply: true };
  }
  throw new Error(`Usage: node scripts/import-cafe-sample-menu.cjs [--apply | --production-preview | --production-apply --confirm=I_APPROVE_CAFE_SAMPLE_CATALOGUE_PRODUCTION_${productionDatabase} --recovery-ready]`);
}

function validateApplyTarget(environment, identity, target) {
  const expectedDatabase = environment.CAFE_SAMPLE_MENU_IMPORT_EXPECTED_DATABASE;
  const expectedHost = environment.CAFE_SAMPLE_MENU_IMPORT_EXPECTED_HOST;
  if (environment.NODE_ENV !== 'development' || !expectedDatabase || !expectedHost
    || environment.CAFE_SAMPLE_MENU_IMPORT_CONFIRM !== APPLY_CONFIRMATION) {
    throw new Error('Apply requires development mode, verified expected database and host, and the explicit Café import confirmation.');
  }
  if (!target || target.database !== expectedDatabase || target.host !== expectedHost
    || identity?.database_name !== target.database || identity?.branch_id !== target.expectedBranch
    || identity?.endpoint_id !== target.endpoint || identity?.is_replica !== false) {
    throw new Error('Connected database identity does not match the explicitly approved Café import target.');
  }
}

function validatePinnedTarget(environment, target) {
  const expectedHost = environment.FITPOD_APPROVED_DB_HOST?.trim().toLowerCase();
  const expectedDatabase = environment.FITPOD_APPROVED_DB_NAME?.trim();
  if (!expectedHost || !expectedDatabase) {
    throw Object.assign(new Error('Independent non-production database host and database-name pins are required.'), {
      code: 'CAFE_IMPORT_TARGET_PINS_MISSING',
    });
  }
  if (!target || target.host !== expectedHost || target.database !== expectedDatabase) {
    throw Object.assign(new Error('Configured test database does not match the independent non-production host and database-name pins.'), {
      code: 'CAFE_IMPORT_TARGET_PIN_MISMATCH',
    });
  }
  return true;
}

module.exports = {
  APPLY_CONFIRMATION,
  assertCatalogueSchema,
  buildImportPlan,
  inspectCatalogueSchema,
  matchKey,
  parseMode,
  runImport,
  validateApplyTarget,
  validateCatalogueSchema,
  validatePinnedTarget,
  validateCatalogue,
};
