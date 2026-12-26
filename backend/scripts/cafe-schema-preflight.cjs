const fs = require('node:fs');
const path = require('node:path');
const { Pool } = require('pg');
const { databasePoolOptions } = require('../src/shared/db/databasePoolOptions');

const EXPECTED_PRODUCTION_ENDPOINT_ID = 'ep-misty-wind-aop7ebup';
const EXPECTED_PRODUCTION_BRANCH_ID = 'br-green-sunset-ao1gag58';
const TABLES = [
  'users', 'customer_profiles', 'staff_profiles', 'cafe_categories', 'cafe_items',
  'cafe_orders', 'order_items', 'cafe_order_status_history',
];
const REQUIRED_BASE_COLUMNS = {
  users: ['id', 'name'],
  customer_profiles: ['id', 'user_id'],
  staff_profiles: ['id', 'user_id'],
  cafe_categories: ['id', 'name', 'description', 'is_active', 'sort_order', 'created_at', 'updated_at'],
  cafe_items: ['id', 'category_id', 'category', 'name', 'description', 'selling_price', 'image_url', 'is_available', 'deleted_at', 'created_at', 'updated_at'],
  cafe_orders: ['id', 'customer_id', 'staff_id', 'guest_name', 'guest_phone', 'total_amount', 'total_cost', 'order_type', 'status', 'created_at', 'updated_at'],
  order_items: ['id', 'order_id', 'item_id', 'quantity', 'unit_price', 'unit_cost'],
};
const PROPOSED_COLUMNS = {
  cafe_orders: ['order_number', 'payment_method', 'pickup_at', 'notes'],
  order_items: ['item_name', 'category_id'],
};

function endpointId(hostname) {
  return hostname.toLowerCase().split('.')[0].replace(/-pooler$/, '');
}

function readTarget(env = process.env) {
  const required = ['TEST_DATABASE_URL', 'TEST_DATABASE_NEON_BRANCH_ID', 'DATABASE_URL', 'DATABASE_NEON_BRANCH_ID'];
  const missing = required.filter((name) => !env[name]?.trim());
  if (missing.length) throw Object.assign(new Error('Approved target identity is incomplete.'), { code: 'TARGET_METADATA_MISSING', missing });

  let options;
  let primary;
  try {
    options = databasePoolOptions(env.TEST_DATABASE_URL);
    primary = databasePoolOptions(env.DATABASE_URL);
  }
  catch { throw Object.assign(new Error('Configured development database target is invalid.'), { code: 'TARGET_URL_INVALID' }); }
  const url = new URL(options.connectionString);
  const primaryUrl = new URL(primary.connectionString);
  const endpoint = endpointId(url.hostname);
  const primaryEndpoint = endpointId(primaryUrl.hostname);
  const database = decodeURIComponent(url.pathname.replace(/^\//, ''));
  const expectedHost = env.FITPOD_ANDROID_DEV_DB_HOST?.trim().toLowerCase() || null;
  const expectedDatabase = env.FITPOD_ANDROID_DEV_DB_NAME?.trim() || null;
  const expectedBranch = env.TEST_DATABASE_NEON_BRANCH_ID;
  const primaryBranch = env.DATABASE_NEON_BRANCH_ID;
  const configuredTlsMode = new URL(env.TEST_DATABASE_URL).searchParams.get('sslmode');
  const rejectionReasons = [];
  if (!url.hostname.toLowerCase().endsWith('.neon.tech')) rejectionReasons.push('target-is-not-neon');
  if (!/^ep-[a-z0-9-]+$/i.test(endpoint)) rejectionReasons.push('endpoint-identity-is-invalid');
  if (expectedHost && url.hostname.toLowerCase() !== expectedHost) rejectionReasons.push('host-does-not-match-local-target-pin');
  if (expectedDatabase && database !== expectedDatabase) rejectionReasons.push('database-does-not-match-local-target-pin');
  if (!/^br-[a-z0-9-]+$/i.test(expectedBranch || '')) rejectionReasons.push('branch-identity-is-missing-or-invalid');
  if (!/^br-[a-z0-9-]+$/i.test(primaryBranch || '') || expectedBranch === primaryBranch) rejectionReasons.push('test-branch-not-distinct-from-primary');
  if (endpoint === primaryEndpoint) rejectionReasons.push('test-endpoint-not-distinct-from-primary');
  if (configuredTlsMode !== 'verify-full') rejectionReasons.push('tls-mode-must-be-verify-full');
  if (endpoint === EXPECTED_PRODUCTION_ENDPOINT_ID) rejectionReasons.push('known-production-endpoint');
  if (expectedBranch === EXPECTED_PRODUCTION_BRANCH_ID) rejectionReasons.push('known-production-branch');
  if (options.ssl?.rejectUnauthorized !== true) rejectionReasons.push('tls-certificate-verification-is-not-enabled');
  if (rejectionReasons.length) {
    throw Object.assign(new Error('Configured target does not match an approved non-production identity.'),
      { code: 'TARGET_IDENTITY_REJECTED', reasons: rejectionReasons });
  }
  return { options, endpoint, database, expectedBranch, host: url.hostname.toLowerCase(),
    sourceVariable: 'TEST_DATABASE_URL',
    independentlyConfiguredHost: Boolean(expectedHost), independentlyConfiguredDatabase: Boolean(expectedDatabase) };
}

async function preflight(target, createPool = (options) => new Pool(options)) {
  const pool = createPool({ ...target.options, max: 1, connectionTimeoutMillis: 10000, application_name: 'fitpod-cafe-read-only-preflight' });
  let client;
  let inTransaction = false;
  try {
    client = await pool.connect();
    const tls = client.connection?.stream;
    if (!tls?.encrypted || tls.authorized !== true || !tls.getProtocol?.()) {
      throw Object.assign(new Error('Database TLS identity was not verified.'), { code: 'TLS_IDENTITY_FAILED' });
    }
    await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    inTransaction = true;
    await client.query("SET LOCAL statement_timeout = '30s'");
    await client.query("SET LOCAL lock_timeout = '2s'");

    // This is deliberately the first SELECT. No schema/data inspection occurs until it matches.
    const { rows: [identity] } = await client.query(`
      SELECT current_database() AS database_name,
             current_user AS principal,
             current_setting('neon.branch_id', true) AS branch_id,
             current_setting('neon.endpoint_id', true) AS endpoint_id,
             host(inet_server_addr()) AS server_address,
             current_setting('server_version') AS server_version,
             pg_is_in_recovery() AS is_replica,
             current_setting('transaction_read_only') = 'on' AS transaction_read_only,
             current_setting('default_transaction_read_only') = 'on' AS default_read_only
    `);
    if (identity.database_name !== target.database || identity.branch_id !== target.expectedBranch ||
        identity.endpoint_id !== target.endpoint || identity.is_replica || !identity.transaction_read_only) {
      throw Object.assign(new Error('Connected database identity differs from the approved development target.'), { code: 'CONNECTED_IDENTITY_MISMATCH' });
    }

    const [relations, columns, constraints, indexes, privileges, functionCheck] = await Promise.all([
      client.query(`SELECT c.relname AS table_name, c.relkind AS relation_kind,
          c.reltuples::bigint AS estimated_rows, pg_total_relation_size(c.oid)::bigint AS total_bytes,
          pg_relation_size(c.oid)::bigint AS heap_bytes
        FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
       WHERE n.nspname = 'public' AND c.relname = ANY($1::text[]) ORDER BY c.relname`, [TABLES]),
      client.query(`SELECT table_name, column_name, data_type, udt_name, is_nullable,
          column_default, is_identity, identity_generation, is_generated,
          numeric_precision, numeric_scale
        FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = ANY($1::text[])
       ORDER BY table_name, ordinal_position`, [TABLES]),
      client.query(`SELECT c.relname AS table_name, k.conname AS constraint_name,
          k.contype AS constraint_type, pg_get_constraintdef(k.oid, true) AS definition,
          k.convalidated AS validated, k.condeferrable AS deferrable, k.condeferred AS initially_deferred
        FROM pg_constraint k JOIN pg_class c ON c.oid = k.conrelid
        JOIN pg_namespace n ON n.oid = c.relnamespace
       WHERE n.nspname = 'public' AND c.relname = ANY($1::text[])
       ORDER BY c.relname, k.contype, k.conname`, [TABLES]),
      client.query(`SELECT tablename AS table_name, indexname AS index_name, indexdef AS definition,
          x.indisvalid AS valid, x.indisready AS ready, x.indisunique AS unique_index
        FROM pg_indexes i JOIN pg_class t ON t.relname = i.tablename
        JOIN pg_namespace n ON n.oid = t.relnamespace AND n.nspname = i.schemaname
        JOIN pg_class ix ON ix.relname = i.indexname AND ix.relnamespace = n.oid
        JOIN pg_index x ON x.indexrelid = ix.oid
       WHERE i.schemaname = 'public' AND i.tablename = ANY($1::text[])
       ORDER BY i.tablename, i.indexname`, [TABLES]),
      client.query(`SELECT t.table_name, c.oid IS NOT NULL AS exists,
          CASE WHEN c.oid IS NULL THEN false ELSE has_table_privilege(current_user,c.oid,'SELECT') END AS can_select,
          CASE WHEN c.oid IS NULL THEN false ELSE has_table_privilege(current_user,c.oid,'INSERT') END AS can_insert,
          CASE WHEN c.oid IS NULL THEN false ELSE has_table_privilege(current_user,c.oid,'UPDATE') END AS can_update,
          CASE WHEN c.oid IS NULL THEN false ELSE has_table_privilege(current_user,c.oid,'DELETE') END AS can_delete
        FROM unnest($1::text[]) AS t(table_name)
        LEFT JOIN pg_namespace n ON n.nspname = 'public'
        LEFT JOIN pg_class c ON c.relnamespace = n.oid AND c.relname = t.table_name
       ORDER BY t.table_name`, [TABLES]),
      client.query(`SELECT to_regprocedure('gen_random_uuid()') IS NOT NULL AS gen_random_uuid_available,
          has_schema_privilege(current_user, 'public', 'USAGE') AS public_schema_usage,
          has_schema_privilege(current_user, 'public', 'CREATE') AS public_schema_create`),
    ]);

    const columnRows = columns.rows;
    const hasColumn = (table, column) => columnRows.some((row) => row.table_name === table && row.column_name === column);
    const schema = Object.fromEntries(Object.entries(REQUIRED_BASE_COLUMNS).map(([table, required]) => {
      const found = new Set(columnRows.filter((row) => row.table_name === table).map((row) => row.column_name));
      return [table, { exists: relations.rows.some((row) => row.table_name === table), missingBaseColumns: required.filter((column) => !found.has(column)) }];
    }));
    const proposed = Object.fromEntries(Object.entries(PROPOSED_COLUMNS).map(([table, names]) => {
      const found = new Set(columnRows.filter((row) => row.table_name === table).map((row) => row.column_name));
      return [table, { present: names.filter((name) => found.has(name)), absentForProposal: names.filter((name) => !found.has(name)) }];
    }));

    const aggregates = {};
    if (hasColumn('cafe_orders', 'status')) {
      aggregates.orderStatuses = (await client.query(`SELECT status::text AS value, count(*)::bigint AS rows
        FROM public.cafe_orders GROUP BY status::text ORDER BY status::text`)).rows;
    }
    if (hasColumn('cafe_orders', 'order_type')) {
      aggregates.orderTypes = (await client.query(`SELECT order_type::text AS value, count(*)::bigint AS rows
        FROM public.cafe_orders GROUP BY order_type::text ORDER BY order_type::text`)).rows;
    }
    if (hasColumn('cafe_orders', 'order_number')) {
      aggregates.orderNumbers = (await client.query(`SELECT
          count(*) FILTER (WHERE order_number IS NULL)::bigint AS null_count,
          (SELECT count(*)::bigint FROM (SELECT order_number FROM public.cafe_orders
            WHERE order_number IS NOT NULL GROUP BY order_number HAVING count(*) > 1) d) AS duplicate_value_count
        FROM public.cafe_orders`)).rows[0];
    } else aggregates.orderNumbers = { columnPresent: false };

    for (const table of ['customer_profiles', 'staff_profiles']) {
      if (hasColumn(table, 'user_id')) {
        aggregates[`${table}UserLinks`] = (await client.query(`SELECT
            count(*)::bigint AS row_count,
            count(*) FILTER (WHERE user_id IS NULL)::bigint AS null_user_count,
            (count(user_id) - count(DISTINCT user_id))::bigint AS duplicate_user_link_count
          FROM public.${table}`)).rows[0];
      }
    }
    if (hasColumn('order_items', 'order_id') && hasColumn('order_items', 'item_id') && relations.rows.some((row) => row.table_name === 'cafe_items')) {
      const hasName = hasColumn('order_items', 'item_name');
      const hasCategory = hasColumn('order_items', 'category_id');
      const hasCategories = relations.rows.some((row) => row.table_name === 'cafe_categories');
      aggregates.orderItemHistory = (await client.query(`SELECT count(*)::bigint AS total_rows,
          count(*) FILTER (WHERE i.id IS NULL)::bigint AS missing_retained_item_count,
          ${hasName ? 'count(*) FILTER (WHERE oi.item_name IS NULL)' : 'NULL::bigint'} AS missing_name_snapshot_count,
          ${hasCategory ? 'count(*) FILTER (WHERE oi.category_id IS NULL)' : 'NULL::bigint'} AS missing_category_snapshot_count,
          ${hasCategory && hasCategories ? 'count(*) FILTER (WHERE oi.category_id IS NOT NULL AND c.id IS NULL)' : 'NULL::bigint'} AS orphan_category_snapshot_count,
          count(*) FILTER (WHERE i.id IS NOT NULL AND (${hasName ? 'oi.item_name IS NULL' : 'TRUE'} OR ${hasCategory ? 'oi.category_id IS NULL' : 'TRUE'}))::bigint AS retained_item_backfill_candidates
        FROM public.order_items oi LEFT JOIN public.cafe_items i ON i.id = oi.item_id
        ${hasCategory && hasCategories ? 'LEFT JOIN public.cafe_categories c ON c.id = oi.category_id' : ''}`)).rows[0];
    }
    if (hasColumn('cafe_orders', 'customer_id') && hasColumn('cafe_orders', 'staff_id') &&
        relations.rows.some((row) => row.table_name === 'customer_profiles') && relations.rows.some((row) => row.table_name === 'staff_profiles')) {
      aggregates.orderProfileReferences = (await client.query(`SELECT
          count(*) FILTER (WHERE o.customer_id IS NOT NULL AND cp.id IS NULL)::bigint AS missing_customer_profile_count,
          count(*) FILTER (WHERE o.staff_id IS NOT NULL AND sp.id IS NULL)::bigint AS missing_staff_profile_count
        FROM public.cafe_orders o LEFT JOIN public.customer_profiles cp ON cp.id = o.customer_id
        LEFT JOIN public.staff_profiles sp ON sp.id = o.staff_id`)).rows[0];
    }
    if (hasColumn('cafe_items', 'category_id') && relations.rows.some((row) => row.table_name === 'cafe_categories')) {
      aggregates.menuCategoryReferences = (await client.query(`SELECT
          count(*) FILTER (WHERE i.category_id IS NOT NULL AND c.id IS NULL)::bigint AS missing_category_count
        FROM public.cafe_items i LEFT JOIN public.cafe_categories c ON c.id = i.category_id`)).rows[0];
    }
    const costDefaults = columnRows.filter((row) =>
      (row.table_name === 'cafe_orders' && row.column_name === 'total_cost') ||
      (row.table_name === 'order_items' && row.column_name === 'unit_cost') ||
      (row.table_name === 'cafe_orders' && row.column_name === 'total_amount') ||
      (row.table_name === 'order_items' && row.column_name === 'unit_price'))
      .map(({ table_name, column_name, data_type, udt_name, is_nullable, column_default, numeric_precision, numeric_scale }) =>
        ({ table_name, column_name, data_type, udt_name, is_nullable, column_default, numeric_precision, numeric_scale }));

    await client.query('ROLLBACK');
    inTransaction = false;
    const report = {
      generatedAt: new Date().toISOString(),
      mode: 'read-only-preflight',
      targetSource: target.sourceVariable,
      identity: {
        database: identity.database_name,
        principal: identity.principal,
        neonBranchId: identity.branch_id,
        endpointId: identity.endpoint_id,
        endpointHost: target.host,
        serverAddress: identity.server_address,
        serverVersion: identity.server_version,
        tlsProtocol: tls.getProtocol(),
        tlsCertificateAndHostnameVerified: true,
        replica: identity.is_replica,
        transactionReadOnly: identity.transaction_read_only,
        roleDefaultReadOnly: identity.default_read_only,
      },
      expectedTargetMetadata: {
        hostSeparatelyConfigured: target.independentlyConfiguredHost,
        databaseSeparatelyConfigured: target.independentlyConfiguredDatabase,
      },
      schema,
      proposedColumns: proposed,
      relations: relations.rows,
      columns: columnRows,
      constraints: constraints.rows,
      indexes: indexes.rows,
      runtimePrincipalPrivileges: privileges.rows,
      schemaFunctionPrivileges: functionCheck.rows[0],
      costAndSellingColumnDefinitions: costDefaults,
      aggregateCompatibilityChecks: aggregates,
      notes: [
        'No customer-identifying data was selected or included.',
        'Migration-role privileges were not tested because no migration principal is configured by this preflight.',
        'No DDL or DML was executed.',
      ],
    };
    const reportName = `cafe-database-preflight-${new Date().toISOString().replace(/[:.]/g, '-')}.json`;
    const reportPath = path.join(__dirname, '../docs', reportName);
    fs.writeFileSync(reportPath, `${JSON.stringify(report, null, 2)}\n`, { flag: 'wx' });
    return { reportPath, report };
  } finally {
    if (client && inTransaction) await client.query('ROLLBACK').catch(() => {});
    client?.release();
    await pool.end();
  }
}

async function main() {
  let target;
  try {
    target = readTarget(process.env);
    const { reportPath, report } = await preflight(target);
    console.log(JSON.stringify({ reportPath, ...report }, null, 2));
  } catch (error) {
    const safeError = {
      code: error.code || 'PREFLIGHT_FAILED',
      missingVariables: error.missing,
      safeReasons: error.reasons,
    };
    console.error('Café read-only preflight stopped safely.', JSON.stringify(safeError));
    process.exitCode = 1;
  }
}

if (require.main === module) main();

module.exports = {
  readTarget,
  preflight,
  REQUIRED_BASE_COLUMNS,
  PROPOSED_COLUMNS,
  EXPECTED_PRODUCTION_ENDPOINT_ID,
  EXPECTED_PRODUCTION_BRANCH_ID,
};
