'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { databasePoolOptions } = require('../src/shared/db/databasePoolOptions');
const { parseMode, runImport, validateApplyTarget, validatePinnedTarget } = require('../src/modules/cafe/services/cafeSampleMenuImport');
const { readTarget, EXPECTED_PRODUCTION_ENDPOINT_ID, EXPECTED_PRODUCTION_BRANCH_ID } = require('./cafe-schema-preflight.cjs');

const EXPECTED_PRODUCTION_DATABASE = 'fitpod_db';
const APPROVED_PRODUCTION_PLAN = Object.freeze({
  categoriesToCreate: 3,
  itemsToCreate: 12,
  categoriesMatched: 0,
  itemsToSkip: 0,
  duplicates: 0,
  orphanItems: 0,
});

function printPlan(result, apply, productionPreview = false, productionApply = false) {
  const verb = apply ? 'Import plan' : (productionPreview ? 'Production read-only preview' : 'Dry-run preview');
  console.log(`${verb}:`);
  if (result.schemaVerified) console.log('Café table structure and required constraints verified.');
  console.log(`Categories to create (${result.categoriesToCreate.length}): ${result.categoriesToCreate.map(row => row.name).join(', ') || 'none'}`);
  console.log(`Existing categories matched (${result.categoriesMatched.length}): ${result.categoriesMatched.map(row => `${row.name} [${row.isActive ? 'active' : 'inactive'}]`).join(', ') || 'none'}`);
  console.log(`Items to create (${result.itemsToCreate.length}): ${result.itemsToCreate.map(row => `${row.category} / ${row.name}`).join('; ') || 'none'}`);
  console.log(`Existing items skipped without changes (${result.itemsToSkip.length}): ${result.itemsToSkip.map(row => `${row.category} / ${row.name} (${row.reason})`).join('; ') || 'none'}`);
  console.log(`Ambiguous duplicate matches (${result.duplicates.length}): ${result.duplicates.map(row => `${row.type}: ${row.category ? `${row.category} / ` : ''}${row.name} (${row.count})`).join('; ') || 'none'}`);
  console.log(`Orphan menu records (${result.orphanItems.length}): ${result.orphanItems.map(row => `${row.category} / ${row.name} [${row.id}]`).join('; ') || 'none'}`);
  if (result.errors.length) {
    console.error(`Validation/import blockers (${result.errors.length}): ${result.errors.join(' ')}`);
    return false;
  }
  if (apply) {
    console.log(productionApply
      ? `Production apply committed ${result.createdCategories.length} categories and ${result.createdItems.length} items; post-commit readback verified.`
      : `Created ${result.createdCategories.length} categories and ${result.createdItems.length} items. Existing records were left unchanged.`);
  } else {
    console.log(productionPreview
      ? 'No database writes were performed. This mode has no production apply operation.'
      : 'No database writes were performed. Use --apply only after reviewing this preview and verifying the approved non-production target.');
  }
  return true;
}

function validateProductionPreviewTarget(environment) {
  const urlValue = environment.DATABASE_URL;
  const configuredBranch = environment.DATABASE_NEON_BRANCH_ID;
  if (!urlValue?.trim() || !configuredBranch?.trim()) {
    throw Object.assign(new Error('Production database identity metadata is incomplete.'), {
      code: 'CAFE_PRODUCTION_TARGET_METADATA_MISSING',
      missing: [!urlValue?.trim() && 'DATABASE_URL', !configuredBranch?.trim() && 'DATABASE_NEON_BRANCH_ID'].filter(Boolean),
    });
  }

  let options;
  let url;
  try {
    options = databasePoolOptions(urlValue);
    url = new URL(urlValue);
  } catch {
    throw Object.assign(new Error('Configured production database target is invalid.'), { code: 'CAFE_PRODUCTION_TARGET_INVALID' });
  }
  const endpoint = url.hostname.toLowerCase().split('.')[0].replace(/-pooler$/, '');
  const database = decodeURIComponent(url.pathname.replace(/^\//, ''));
  const reasons = [];
  if (options.ssl?.rejectUnauthorized !== true) reasons.push('tls-certificate-verification-is-not-enabled');
  if (!url.hostname.toLowerCase().endsWith('.neon.tech')) reasons.push('target-is-not-neon');
  if (endpoint !== EXPECTED_PRODUCTION_ENDPOINT_ID) reasons.push('endpoint-is-not-the-configured-production-endpoint');
  if (configuredBranch !== EXPECTED_PRODUCTION_BRANCH_ID) reasons.push('branch-is-not-the-configured-production-branch');
  if (database !== EXPECTED_PRODUCTION_DATABASE) reasons.push('database-is-not-the-configured-production-database');
  if (reasons.length) throw Object.assign(new Error('Production target identity was rejected.'), {
    code: 'CAFE_PRODUCTION_TARGET_REJECTED', reasons,
  });
  return { options, host: url.hostname.toLowerCase(), endpoint, database, expectedBranch: configuredBranch,
    sourceVariable: 'DATABASE_URL' };
}

function assertVerifiedTlsSocket(tls) {
  if (!tls?.encrypted || tls.authorized !== true) {
    throw Object.assign(new Error('Database TLS identity was not verified.'), {
      code: 'CAFE_PRODUCTION_TLS_IDENTITY_FAILED',
    });
  }
  return true;
}

function validateProductionConnectionIdentity(identity, target) {
  if (identity?.database_name !== target.database || identity?.branch_id !== EXPECTED_PRODUCTION_BRANCH_ID
    || identity?.endpoint_id !== EXPECTED_PRODUCTION_ENDPOINT_ID || identity?.is_replica !== false) {
    throw Object.assign(new Error('Connected database identity differs from the configured production target.'), {
      code: 'CAFE_PRODUCTION_CONNECTED_IDENTITY_MISMATCH',
    });
  }
  return true;
}

function formatFailure(error, apply, productionPreview = false, productionStage = 'target-validation', productionApply = false) {
  if (error?.code?.startsWith('CAFE_PRODUCTION_')) {
    return `Café production operation stopped safely (${error.code}${error.reasons?.length ? `: ${error.reasons.join(', ')}` : ''}${error.missing?.length ? `; missing ${error.missing.join(', ')}` : ''}).`;
  }
  if (error?.code === 'CAFE_IMPORT_TARGET_PINS_MISSING') return 'Café sample import stopped before connecting: independent non-production database host and database-name pins are required.';
  if (error?.code === 'CAFE_IMPORT_TARGET_PIN_MISMATCH') return 'Café sample import stopped before connecting: the configured test database does not match its independent non-production pins.';
  if (error?.code === 'CAFE_SAMPLE_SCHEMA_MISMATCH') return `Café table structure check failed: ${error.message}`;
  if (error?.code === 'CAFE_SAMPLE_IMPORT_VERIFICATION_FAILED') {
    return 'Café sample records were committed, but post-commit verification failed. Do not rerun automatically; inspect the committed records before taking further action.';
  }
  if (error?.code === 'CAFE_SAMPLE_IMPORT_ROLLBACK_FAILED') {
    return 'Café sample transaction rollback could not be confirmed. Do not retry; inspect database state read-only and follow the approved recovery plan.';
  }
  if (productionApply && error?.code === 'CAFE_PRODUCTION_CONFIRMATION_REQUIRED') {
    return 'Café production apply stopped: both the catalogue/database confirmation and recovery-readiness acknowledgement are required.';
  }
  if (apply && error?.code === 'CAFE_SAMPLE_IMPORT_WRITE') {
    return `Café sample import failed at ${error.message} The transaction was rolled back; no records from this run were committed.`;
  }
  if (productionPreview || productionApply) {
    const safeCode = /^[A-Z0-9_]+$/.test(String(error?.code || '')) ? ` (error code ${error.code})` : '';
    return productionApply
      ? `Café production apply stopped during ${productionStage}${safeCode}. Check outcome read-only before retrying; no automatic repair was attempted.`
      : `Café production preview stopped safely during ${productionStage}${safeCode}. No write was attempted.`;
  }
  return apply
    ? 'Café sample import failed or was blocked. Any open transaction was rolled back; check the approved non-production target and backend logs.'
    : 'Café sample preview failed. Confirm the approved non-production TEST_DATABASE_URL and branch identity, then check backend logs.';
}

async function main(args = process.argv.slice(2)) {
  let mode;
  try { mode = parseMode(args, { productionDatabase: EXPECTED_PRODUCTION_DATABASE }); } catch (error) {
    console.error(error.code === 'CAFE_PRODUCTION_CONFIRMATION_REQUIRED'
      ? 'Café production apply stopped: both the exact catalogue/database confirmation and recovery-readiness acknowledgement are required.'
      : error.message);
    process.exitCode = 2;
    return;
  }

  require('dotenv').config({ path: path.resolve(__dirname, '../.env') });
  const catalogue = JSON.parse(fs.readFileSync(
    path.join(__dirname, '../src/modules/cafe/data/sampleMenuCatalogue.json'), 'utf8'
  ));
  let pool;
  let client;
  let productionStage = 'target-validation';
  try {
    const productionMode = mode.productionPreview || mode.productionApply;
    const target = productionMode ? validateProductionPreviewTarget(process.env) : readTarget(process.env);
    if (!productionMode) validatePinnedTarget(process.env, target);
    const { Pool } = require('pg');
    pool = new Pool({ ...target.options, max: 1, connectionTimeoutMillis: 10000,
      application_name: 'fitpod-cafe-sample-menu-import' });
    productionStage = 'database-connection';
    client = await pool.connect();
    productionStage = 'tls-verification';
    const tls = client.connection?.stream;
    assertVerifiedTlsSocket(tls);
    productionStage = 'live-identity-query';
    const identityResult = await client.query(`
      SELECT current_database() AS database_name,
             current_setting('neon.branch_id', true) AS branch_id,
             current_setting('neon.endpoint_id', true) AS endpoint_id,
             pg_is_in_recovery() AS is_replica
    `);
    const identity = identityResult.rows[0];
    if (productionMode) validateProductionConnectionIdentity(identity, target);
    else if (identity?.database_name !== target.database || identity?.branch_id !== target.expectedBranch
      || identity?.endpoint_id !== target.endpoint || identity?.is_replica !== false) {
      throw new Error('Connected database identity differs from the configured non-production target.');
    }
    productionStage = 'schema-and-read-only-catalogue-preview';
    if (mode.productionPreview) {
      console.log(`Verified read-only production target: database=${target.database}, host=${target.host}, branch=${identity.branch_id}, endpoint=${identity.endpoint_id}, TLS certificate and hostname verified (${tls.getProtocol()}).`);
    } else if (mode.productionApply) {
      console.log(`Verified production target for guarded Café sample apply: database=${target.database}, host=${target.host}, branch=${identity.branch_id}, endpoint=${identity.endpoint_id}, TLS certificate and hostname verified (${tls.getProtocol()}).`);
    }
    if (!mode.productionApply) {
      client.release();
      client = null;
    }
    if (mode.apply && !mode.productionApply) {
      validateApplyTarget(process.env, identity, target);
    }
    productionStage = mode.productionApply ? 'guarded-transaction-and-readback' : 'schema-and-read-only-catalogue-preview';
    const result = await runImport({ pool, catalogue, apply: mode.apply,
      expectedPlan: mode.productionApply ? APPROVED_PRODUCTION_PLAN : null,
      client: mode.productionApply ? client : null });
    if (mode.productionApply) {
      client.release();
      client = null;
    }
    if (!printPlan(result, mode.apply, mode.productionPreview, mode.productionApply)) process.exitCode = 1;
  } catch (error) {
    console.error(formatFailure(error, mode.apply, mode.productionPreview, productionStage, mode.productionApply));
    process.exitCode = 1;
  } finally {
    client?.release();
    await pool?.end();
  }
}

if (require.main === module) main();

module.exports = { APPROVED_PRODUCTION_PLAN, assertVerifiedTlsSocket, formatFailure, main, printPlan,
  validateProductionPreviewTarget, validateProductionConnectionIdentity };
