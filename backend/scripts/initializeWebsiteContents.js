const PRODUCTION_CONFIRMATION = 'I_APPROVE_PRODUCTION_WEBSITE_CONTENTS_INITIALIZATION';
const DEVELOPMENT_CONFIRMATION = 'I_HAVE_VERIFIED_THIS_IS_THE_APPROVED_DEVELOPMENT_DATABASE';
const TARGET_KEYS = ['home', 'about', 'our-pod', 'services', 'cafe', 'faq', 'contact', 'shared-header', 'shared-footer'];

const prepareDefaults = () => {
  const { getDefaultContent } = require('../src/modules/website-content/content/websiteContentContracts');
  const { validateContent } = require('../src/modules/website-content/validators/websiteContentValidators');
  return TARGET_KEYS.map((contentKey) => {
    const content = getDefaultContent(contentKey);
    if (validateContent(contentKey, content).length) throw new Error(`Source defaults for ${contentKey} failed validation.`);
    return { contentKey, content };
  });
};

const parseDatabaseEndpoint = (connectionString) => {
  try {
    const url = new URL(connectionString);
    return { host: url.hostname, database: decodeURIComponent(url.pathname.slice(1)) };
  } catch {
    throw new Error('DATABASE_URL is missing or invalid.');
  }
};

const validateInitializationConfirmation = (environment, production = false) => {
  if (production) {
    if (environment.NODE_ENV !== 'production') throw new Error('Production initialization requires NODE_ENV=production.');
    if (environment.WEBSITE_CONTENTS_INIT_CONFIRM !== PRODUCTION_CONFIRMATION) {
      throw new Error('Set WEBSITE_CONTENTS_INIT_CONFIRM to the explicit production approval phrase before writing.');
    }
  } else {
    if (environment.NODE_ENV !== 'development') throw new Error('Initializer requires NODE_ENV=development unless --production is specified.');
    if (environment.WEBSITE_CONTENTS_INIT_CONFIRM !== DEVELOPMENT_CONFIRMATION) {
      throw new Error('Set WEBSITE_CONTENTS_INIT_CONFIRM only after verifying this is the approved development database.');
    }
  }
  if (!environment.WEBSITE_CONTENTS_INIT_EXPECTED_DATABASE) {
    throw new Error('Set WEBSITE_CONTENTS_INIT_EXPECTED_DATABASE to the verified database name.');
  }
  if (!environment.WEBSITE_CONTENTS_INIT_EXPECTED_HOST) {
    throw new Error('Set WEBSITE_CONTENTS_INIT_EXPECTED_HOST to the verified Neon endpoint host.');
  }
};

const validateInitializationEnvironment = (environment, endpoint, production = false) => {
  validateInitializationConfirmation(environment, production);
  if (environment.WEBSITE_CONTENTS_INIT_EXPECTED_DATABASE !== endpoint.database) {
    throw new Error('The connected database name does not match WEBSITE_CONTENTS_INIT_EXPECTED_DATABASE.');
  }
  if (environment.WEBSITE_CONTENTS_INIT_EXPECTED_HOST !== endpoint.host) {
    throw new Error('The connected endpoint does not match WEBSITE_CONTENTS_INIT_EXPECTED_HOST.');
  }
};

const verifyWebsiteContentsSchema = async (pool) => {
  const result = await pool.query(
    `SELECT c.column_name, c.data_type, c.is_nullable, c.character_maximum_length,
            c.column_default,
            EXISTS (
              SELECT 1 FROM pg_constraint pc
              JOIN pg_class t ON t.oid = pc.conrelid
              JOIN pg_namespace n ON n.oid = t.relnamespace
              JOIN pg_attribute a ON a.attrelid = t.oid AND a.attname = c.column_name
              WHERE n.nspname = 'public' AND t.relname = 'website_contents'
                AND pc.contype = 'p' AND pc.conkey = ARRAY[a.attnum]::smallint[]
            ) AS is_primary_key,
            EXISTS (
              SELECT 1 FROM pg_constraint pc
              JOIN pg_class t ON t.oid = pc.conrelid
              JOIN pg_namespace n ON n.oid = t.relnamespace
              JOIN pg_attribute a ON a.attrelid = t.oid AND a.attname = c.column_name
              WHERE n.nspname = 'public' AND t.relname = 'website_contents'
                AND pc.contype = 'u' AND pc.conkey = ARRAY[a.attnum]::smallint[]
            ) AS is_unique
       FROM information_schema.columns c
       JOIN pg_class table_class ON table_class.relname = c.table_name AND table_class.relkind = 'r'
       JOIN pg_namespace table_schema ON table_schema.oid = table_class.relnamespace AND table_schema.nspname = c.table_schema
      WHERE c.table_schema = 'public' AND c.table_name = 'website_contents'
      ORDER BY c.ordinal_position`
  );
  const columns = result.rows;
  const expected = [
    ['id', 'uuid', 'NO'], ['content_key', 'character varying', 'NO'],
    ['draft_content', 'jsonb', 'NO'], ['published_content', 'jsonb', 'YES'],
    ['version', 'integer', 'NO'], ['published_version', 'integer', 'YES'],
    ['created_at', 'timestamp with time zone', 'NO'], ['updated_at', 'timestamp with time zone', 'NO'],
    ['published_at', 'timestamp with time zone', 'YES'],
  ];
  const valid = columns.length === expected.length && expected.every(([name, type, nullable], index) => {
    const c = columns[index];
    return c.column_name === name && c.data_type === type && c.is_nullable === nullable;
  }) && columns[0]?.is_primary_key === true && columns[1]?.is_unique === true
    && columns[0]?.column_default?.includes('gen_random_uuid')
    && columns[1]?.character_maximum_length === 32
    && columns[4]?.column_default === '1'
    && columns[6]?.column_default?.includes('now()')
    && columns[7]?.column_default?.includes('now()');
  const checks = await pool.query(
    `SELECT conname FROM pg_constraint
      WHERE conrelid = 'public.website_contents'::regclass AND contype = 'c'`
  );
  const expectedChecks = [
    ['website_contents_phase03_target_key_check', 'website_contents_content_key_check'],
    ['website_contents_phase03_version_check', 'website_contents_version_check'],
    ['website_contents_phase03_draft_structure_check', 'website_contents_draft_structure_check'],
    ['website_contents_phase03_published_structure_check', 'website_contents_published_structure_check'],
    ['website_contents_phase03_publication_metadata_check', 'website_contents_publication_metadata_check'],
  ];
  const presentChecks = new Set(checks.rows.map(({ conname }) => conname));
  if (!valid || expectedChecks.some((names) => !names.some((name) => presentChecks.has(name)))) {
    throw new Error('Existing public.website_contents schema does not match the expected nine-column CMS schema and constraints.');
  }
  return columns;
};

const runInitializer = async ({ pool, service, environment = process.env, production = false, dryRun = false, endpoint }) => {
  validateInitializationConfirmation(environment, production);
  endpoint ||= parseDatabaseEndpoint(environment.DATABASE_URL);
  validateInitializationEnvironment(environment, endpoint, production);
  const identity = await pool.query('SELECT current_database() AS database_name, inet_server_addr()::text AS server_address');
  if (identity.rows[0]?.database_name !== endpoint.database) {
    throw new Error('The live database identity does not match the DATABASE_URL database name.');
  }
  await verifyWebsiteContentsSchema(pool);
  const defaults = prepareDefaults();
  if (dryRun) {
    const existing = await pool.query('SELECT content_key FROM public.website_contents ORDER BY content_key');
    const existingKeys = new Set(existing.rows.map((row) => row.content_key));
    return { dryRun: true, targets: defaults.map(({ contentKey }) => contentKey), wouldInsert: defaults.map(({ contentKey }) => contentKey).filter((key) => !existingKeys.has(key)), wouldSkip: defaults.map(({ contentKey }) => contentKey).filter((key) => existingKeys.has(key)) };
  }
  return service.initializeDefaults();
};

const main = async () => {
  require('dotenv').config();
  const production = process.argv.includes('--production');
  const dryRun = process.argv.includes('--dry-run');
  if (process.argv.slice(2).some((arg) => !['--production', '--dry-run'].includes(arg))) {
    console.error('Usage: node scripts/initializeWebsiteContents.js [--production] [--dry-run]');
    process.exitCode = 2;
    return;
  }
  try {
    validateInitializationConfirmation(process.env, production);
    validateInitializationEnvironment(process.env, parseDatabaseEndpoint(process.env.DATABASE_URL), production);
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
    return;
  }
  const pool = require('../src/shared/db/db');
  try {
    const { createWebsiteContentService } = require('../src/modules/website-content/services/websiteContentService');
    const result = await runInitializer({ pool, service: createWebsiteContentService(), production, dryRun });
    if (dryRun) {
      console.log(`Dry run complete; no database writes performed. Verified targets: ${result.targets.join(', ')}.`);
      console.log(`Would insert: ${result.wouldInsert.join(', ') || 'none'}; would leave unchanged: ${result.wouldSkip.join(', ') || 'none'}.`);
    } else {
      console.log(`Website content initialization complete. Inserted: ${result.inserted.length}; skipped: ${result.skipped.length}.`);
      if (result.inserted.length) console.log(`Inserted targets: ${result.inserted.join(', ')}`);
      if (result.skipped.length) console.log(`Existing targets left unchanged: ${result.skipped.join(', ')}`);
    }
  } catch (error) {
    console.error(error.statusCode ? error.message : 'Website content initialization failed. Check the approved database and backend logs.');
    process.exitCode = 1;
  } finally {
    await pool.end();
  }
};

if (require.main === module) main();

module.exports = {
  CONFIRMATION: DEVELOPMENT_CONFIRMATION, PRODUCTION_CONFIRMATION, DEVELOPMENT_CONFIRMATION, TARGET_KEYS,
  parseDatabaseEndpoint, prepareDefaults, runInitializer, verifyWebsiteContentsSchema,
  validateInitializationConfirmation, validateInitializationEnvironment,
};
