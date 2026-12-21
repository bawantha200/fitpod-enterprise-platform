const { Pool } = require('pg');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const { databasePoolOptions } = require('../src/shared/db/databasePoolOptions');

const productionPooler = 'ep-misty-wind-aop7ebup-pooler.c-2.ap-southeast-1.aws.neon.tech';
const database = 'fitpod_db';
const role = 'neondb_owner';
const baselineTables = ['users', 'customer_profiles', 'user_auth_providers', 'better_auth_user_mappings',
  'wallets', 'payments', 'wallet_transactions', 'bookings'];
const readMigration = name => readFileSync(resolve(__dirname, '../database/migrations', name), 'utf8');

function requireEvidence(condition, code) {
  if (!condition) throw Object.assign(new Error(code), { code });
}

function validatedTargets(env) {
  const production = new URL(databasePoolOptions(env.DATABASE_URL).connectionString);
  requireEvidence(production.hostname === productionPooler && production.username === role &&
    production.pathname === `/${database}`, 'PRODUCTION_TARGET_MISMATCH');
  const recoveryHost = env.FITPOD_RECOVERY_HOST;
  const recoveryName = env.FITPOD_RECOVERY_NAME;
  const parent = env.FITPOD_RECOVERY_PARENT_ID;
  const branch = env.FITPOD_RECOVERY_BRANCH_ID;
  const source = env.FITPOD_PRODUCTION_BRANCH_ID;
  const created = Date.parse(env.FITPOD_RECOVERY_CREATED_AT);
  const fork = Date.parse(env.FITPOD_RECOVERY_FORK_TIMESTAMP);
  const parentLsn = env.FITPOD_RECOVERY_PARENT_LSN;
  const now = Date.now();
  requireEvidence(/^ep-[a-z0-9-]+\.[a-z0-9.-]+\.neon\.tech$/.test(recoveryHost || '') &&
    !recoveryHost.startsWith('ep-misty-wind-aop7ebup.') && !recoveryHost.startsWith('ep-misty-wind-aop7ebup-pooler.') &&
    /^fitpod-production-(?:backup|pre-auth)-[a-z0-9-]+$/.test(recoveryName || '') &&
    /^br-[a-z0-9-]+$/.test(branch || '') && /^br-[a-z0-9-]+$/.test(source || '') && branch !== source && parent === source &&
    env.FITPOD_RECOVERY_NO_EXPIRY === 'true' &&
    created <= now && now - created <= 6 * 60 * 60 * 1000 &&
    (Number.isFinite(fork) ? fork <= created && now - fork <= 6 * 60 * 60 * 1000
      : /^[0-9a-f]{1,8}\/[0-9a-f]{1,8}$/i.test(parentLsn || '')),
  'RECOVERY_DETAILS_MISSING_OR_STALE');

  // Use the unpooled host for session-level timeouts and concurrent index creation.
  production.hostname = productionPooler.replace('-pooler.', '.');
  const recovery = new URL(env.FITPOD_RECOVERY_DATABASE_URL || production.href);
  if (!env.FITPOD_RECOVERY_DATABASE_URL) recovery.hostname = recoveryHost;
  requireEvidence(recovery.hostname === recoveryHost && recovery.pathname === `/${database}` &&
    recovery.username === role, 'RECOVERY_ENDPOINT_MISMATCH');
  return { production, recovery, recoveryName, branch, created, fork, parentLsn };
}

async function checkConnection(client) {
  requireEvidence(client.connection.stream.encrypted === true && client.connection.stream.authorized === true, 'TLS_UNVERIFIED');
  const { rows: [target] } = await client.query('SELECT current_database() AS name, current_user AS role');
  requireEvidence(target.name === database && target.role === role, 'CONNECTED_TARGET_MISMATCH');
}

async function inspect(client, production, parentLsn) {
  await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
  try {
    await client.query("SET LOCAL statement_timeout = '10s'");
    await client.query("SET LOCAL lock_timeout = '2s'");
    await client.query("SET LOCAL timezone = 'UTC'");
    const { rows: [snapshot] } = await client.query(`SELECT
      (SELECT count(*)::int FROM (SELECT 1 FROM public.users WHERE email IS NOT NULL GROUP BY
        lower(btrim(email)) HAVING count(*) > 1) AS duplicates) AS collisions,
      (SELECT count(*)::int FROM (SELECT 1 FROM public.customer_profiles GROUP BY user_id HAVING count(*) > 1)
        AS duplicates) AS profile_collisions,
      has_schema_privilege('public', 'CREATE') AND
        pg_has_role((SELECT relowner FROM pg_class WHERE oid = 'public.users'::regclass), 'USAGE') AND
        pg_has_role((SELECT relowner FROM pg_class WHERE oid = 'public.user_auth_providers'::regclass), 'USAGE') AS migration_access,
      NOT EXISTS (SELECT 1 FROM pg_locks WHERE relation IN ('public.users'::regclass, 'public.user_auth_providers'::regclass)
        AND (NOT granted OR mode = 'AccessExclusiveLock')) AS no_lock_conflict,
      COALESCE((SELECT indisvalid FROM pg_index WHERE indexrelid = to_regclass('public.users_fitpod_canonical_email_unique')), true)
        AS canonical_index_valid`);
    requireEvidence(!production || (snapshot.collisions === 0 && snapshot.profile_collisions === 0 &&
      snapshot.migration_access && snapshot.no_lock_conflict && snapshot.canonical_index_valid), 'PRODUCTION_PREFLIGHT_BLOCKED');
    const { rows: schema } = await client.query(`SELECT table_name, column_name, udt_name, is_nullable
      FROM information_schema.columns WHERE table_schema = 'public' AND table_name = ANY($1)
        AND NOT (table_name = 'user_auth_providers' AND column_name = 'direct_issuer')
      ORDER BY table_name, ordinal_position`, [baselineTables]);
    requireEvidence(['users', 'customer_profiles', 'user_auth_providers', 'better_auth_user_mappings', 'wallets', 'payments', 'bookings']
      .every(table => schema.some(column => column.table_name === table)), 'BASELINE_SCHEMA_INCOMPLETE');
    if (!parentLsn) return { schema };

    const { rows: [position] } = await client.query(`SELECT $1::pg_lsn <= pg_current_wal_lsn() AS contains_fork`, [parentLsn]);
    requireEvidence(position.contains_fork, 'RECOVERY_WAL_POSITION_MISMATCH');
    // A recent creation time is not a fork timestamp. When only an LSN is available,
    // compare the complete bounded public data state rather than assume its age.
    const { rows: tables } = await client.query(`SELECT c.relname AS name FROM pg_catalog.pg_class c
      JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p') ORDER BY c.relname`);
    const { rows: catalog } = await client.query(`SELECT 'column' AS kind, table_name AS name,
         column_name AS key, concat_ws('|', udt_name, is_nullable, column_default) AS definition
      FROM information_schema.columns WHERE table_schema = 'public' AND table_name = ANY($1::text[])
      UNION ALL
      SELECT 'constraint', t.relname, c.conname, pg_get_constraintdef(c.oid)
      FROM pg_constraint c JOIN pg_class t ON t.oid = c.conrelid
      JOIN pg_namespace n ON n.oid = t.relnamespace WHERE n.nspname = 'public' AND t.relname = ANY($1::text[])
      UNION ALL
      SELECT 'index', tablename, indexname, indexdef FROM pg_indexes WHERE schemaname = 'public' AND tablename = ANY($1::text[])
      ORDER BY 1, 2, 3, 4`, [tables.map(table => table.name)]);
    const fingerprints = [];
    for (const { name } of tables) {
      const identifier = `"${name.replaceAll('"', '""')}"`;
      const { rows: [result] } = await client.query(`SELECT count(*)::int AS rows,
        encode(sha256(convert_to(coalesce(string_agg(digest, '' ORDER BY digest), ''), 'UTF8')), 'hex') AS fingerprint
        FROM (SELECT encode(sha256(convert_to(to_jsonb(row_data)::text, 'UTF8')), 'hex') AS digest
          FROM public.${identifier} row_data LIMIT 5001) AS bounded`);
      requireEvidence(result.rows <= 5000, 'RECOVERY_DATA_COMPARISON_LIMIT');
      fingerprints.push({ name, ...result });
    }
    return { schema, catalog, fingerprints };
  } finally {
    await client.query('ROLLBACK');
  }
}

async function main() {
  const targets = validatedTargets(process.env);
  const pools = [targets.production, targets.recovery].map(url => new Pool({
    ...databasePoolOptions(url.href), connectionTimeoutMillis: 15000, max: 1,
  }));
  try {
    const live = await pools[0].connect();
    try {
      const recovery = await pools[1].connect();
      try {
        await Promise.all([checkConnection(live), checkConnection(recovery)]);
        const lsnOnly = Number.isFinite(targets.fork) ? null : targets.parentLsn;
        const [liveState, recoveryState] = await Promise.all([inspect(live, true, lsnOnly), inspect(recovery, false, lsnOnly)]);
        requireEvidence(JSON.stringify(liveState.schema) === JSON.stringify(recoveryState.schema) &&
          JSON.stringify(liveState.catalog) === JSON.stringify(recoveryState.catalog), 'RECOVERY_SCHEMA_DIFFERS');
        if (lsnOnly) {
          const changes = liveState.fingerprints.filter((row, index) =>
            JSON.stringify(row) !== JSON.stringify(recoveryState.fingerprints[index]));
          if (changes.length) console.info('Recovery differs from production in public tables', changes.map(row => row.name));
          requireEvidence(changes.length === 0, 'RECOVERY_DATA_DIFFERS');
        }
        console.info('Verified recovery schema and fresh branch point', {
          name: targets.recoveryName, branchId: targets.branch,
          created: new Date(targets.created).toISOString(),
          ...(lsnOnly ? { parentLsn: lsnOnly, matchingPublicTables: liveState.fingerprints.length }
            : { fork: new Date(targets.fork).toISOString() }),
        });
      } finally {
        recovery.release();
      }
      if (!process.argv.includes('--apply')) return;
      const { rows: [lock] } = await live.query("SELECT pg_try_advisory_lock(hashtext('fitpod-auth-migration-20261209')) AS acquired");
      requireEvidence(lock.acquired, 'MIGRATION_ALREADY_RUNNING');
      try {
        await live.query("SET lock_timeout = '3s'");
        await live.query("SET statement_timeout = '60s'");
        await live.query(readMigration('20261206_create_revoked_auth_sessions.sql'));
        console.info('Revocation tables ready.');
        await live.query(readMigration('20261209_direct_social_runtime.sql'));
        console.info('Direct identity provenance and shared replay tables ready.');
        const { rows: [index] } = await live.query(`SELECT indisvalid, indisunique, indpred IS NULL AS global,
          indrelid = 'public.users'::regclass AS correct_table, pg_get_expr(indexprs, indrelid) AS expression
          FROM pg_index WHERE indexrelid = to_regclass('public.users_fitpod_canonical_email_unique')`);
        if (index) {
          requireEvidence(index.indisvalid && index.indisunique && index.global && index.correct_table &&
            ['lower(btrim((email)::text))', 'lower(btrim(email))'].includes(index.expression), 'CANONICAL_INDEX_CONFLICT');
        } else {
          for (const statement of readMigration('20261209_users_fitpod_canonical_email_unique.sql').split(';')) {
            if (statement.trim()) await live.query(statement);
          }
        }
        console.info('Canonical email unique index ready.');
      } catch (error) {
        await live.query('ROLLBACK').catch(() => {});
        throw error;
      } finally {
        await live.query("SELECT pg_advisory_unlock(hashtext('fitpod-auth-migration-20261209'))");
      }
    } finally {
      live.release();
    }
  } finally {
    await Promise.all(pools.map(pool => pool.end()));
  }
}

main().catch(error => {
  console.error('Authentication migration stopped', { code: error.code || 'CONNECTION_OR_CONFIGURATION_ERROR' });
  process.exitCode = 1;
});
