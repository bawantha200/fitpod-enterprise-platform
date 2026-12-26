'use strict';

// Deliberately separate from application startup. The operator must provide an
// approved migration-role URL through the protected process environment.
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const { Client } = require('pg');
const { databasePoolOptions } = require('../src/shared/db/databasePoolOptions');

const database = 'fitpod_db';
const role = 'neondb_owner';
const migrationBranch = process.env.FITPOD_PER_POD_MIGRATION_BRANCH_ID;
const approval = process.env.FITPOD_PER_POD_MIGRATION_APPROVAL;
const expectedApproval = migrationBranch && `${database}:${migrationBranch}:per-pod-booking-configuration`;
const source = resolve(__dirname, '../database/migrations/20261226_per_pod_booking_configuration.sql');

function requireEvidence(condition, code) {
  if (!condition) throw Object.assign(new Error(code), { code });
}

async function applyPerPodMigration(client, sql = readFileSync(source, 'utf8')) {
  let stage = 'connect';
  let committed = false;
  try {
    stage = 'begin';
    await client.query('BEGIN');
    stage = 'pre-migration-snapshot';
    const { rows: [before] } = await client.query(`SELECT
      (SELECT count(*)::int FROM public.bookings) AS bookings,
      (SELECT count(*)::int FROM public.payments) AS payments`);
    await client.query("SET lock_timeout = '2s'; SET statement_timeout = '60s';");
    stage = 'migration';
    await client.query(sql);

    stage = 'pre-commit-verification';
    const { rows: [after] } = await client.query(`SELECT
      (SELECT count(*)::int FROM public.bookings) AS bookings,
      (SELECT count(*)::int FROM public.payments) AS payments,
      (SELECT count(*)::int FROM public.pods WHERE deleted_at IS NULL) AS active_pods,
      (SELECT count(*)::int FROM public.pod_booking_configurations c
        JOIN public.pods p ON p.id = c.pod_id WHERE p.deleted_at IS NULL) AS configured_pods,
      (SELECT count(*)::int FROM public.booking_pricing_rules r
        JOIN public.pods p ON p.id = r.pod_id
        WHERE p.deleted_at IS NULL AND r.is_active AND r.is_default) AS active_pod_defaults,
      (SELECT count(*)::int FROM public.booking_pricing_rules
        WHERE pod_id IS NULL AND is_active AND is_default) AS global_defaults,
      (SELECT count(*)::int FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
        WHERE n.nspname='public' AND c.relname IN
          ('booking_pricing_rules_one_active_default_global_idx', 'booking_pricing_rules_one_active_default_pod_idx')
        AND c.relkind='i') AS scoped_indexes,
      (SELECT count(*)::int FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
        WHERE n.nspname='public' AND c.relname='unique_active_default_pricing_rule') AS legacy_indexes`);
    requireEvidence(after.bookings === before.bookings && after.payments === before.payments &&
      after.configured_pods === after.active_pods && after.active_pod_defaults === after.active_pods,
    'POST_MIGRATION_VERIFICATION_FAILED');
    requireEvidence(after.global_defaults === 1 && after.scoped_indexes === 2 && after.legacy_indexes === 0,
      'PRICING_INDEX_VERIFICATION_FAILED');
    stage = 'commit';
    await client.query('COMMIT');
    committed = true;
    return after;
  } catch (error) {
    if (!committed) await client.query('ROLLBACK').catch(() => {});
    error.migrationStage = stage;
    throw error;
  }
}

async function main() {
  requireEvidence(/^br-[a-z0-9-]+$/.test(migrationBranch || ''), 'MIGRATION_BRANCH_REQUIRED');
  requireEvidence(approval === expectedApproval, 'MIGRATION_APPROVAL_REQUIRED');
  requireEvidence(process.env.FITPOD_MIGRATION_DATABASE_URL, 'FITPOD_MIGRATION_DATABASE_URL_REQUIRED');

  const options = databasePoolOptions(process.env.FITPOD_MIGRATION_DATABASE_URL);
  const client = new Client({ ...options, connectionTimeoutMillis: 15000 });
  client.on('error', error => console.error('Migration client error:', error.code || error.message));
  let stage = 'connect';
  try {
    await client.connect();
    stage = 'target-verification';
    requireEvidence(client.connection.stream.encrypted === true &&
      client.connection.stream.authorized === true, 'TLS_UNVERIFIED');
    const { rows: [identity] } = await client.query(`SELECT current_database() AS database_name,
      current_user AS current_user, session_user AS session_user,
      current_setting('neon.branch_id', true) AS branch_id`);
    requireEvidence(identity.database_name === database && identity.current_user === role &&
      identity.session_user === role && identity.branch_id === migrationBranch,
    'MIGRATION_TARGET_MISMATCH');
    const after = await applyPerPodMigration(client);
    console.info('Per-pod booking configuration migration applied and verified.', {
      database: identity.database_name, branch: identity.branch_id,
      activePods: after.active_pods, configuredPods: after.configured_pods,
      activePodDefaults: after.active_pod_defaults, globalDefaults: after.global_defaults,
      bookingsPreserved: after.bookings, paymentsPreserved: after.payments,
    });
  } catch (error) {
    error.migrationStage ||= stage;
    throw error;
  } finally {
    await client.end().catch(() => {});
  }
}

if (require.main === module) main().catch(error => {
  console.error('Per-pod booking configuration migration stopped:', {
    sqlstate: error.code || 'UNKNOWN',
    constraint: error.constraint || null,
    table: error.table || null,
    stage: error.migrationStage || 'startup',
  });
  process.exitCode = 1;
});

module.exports = { applyPerPodMigration };
