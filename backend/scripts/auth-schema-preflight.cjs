const { Pool } = require("pg");
const { databasePoolOptions } = require("../src/shared/db/databasePoolOptions");
let stage = "verify-target";

async function main() {
  const { FITPOD_AUTH_DB_HOST: expectedHost, FITPOD_AUTH_DB_NAME: expectedDatabase, DATABASE_URL } = process.env;
  const options = databasePoolOptions(DATABASE_URL);
  const target = new URL(options.connectionString);
  if (!expectedHost || !expectedDatabase || target.hostname !== expectedHost ||
      decodeURIComponent(target.pathname.slice(1)) !== expectedDatabase || !target.hostname.endsWith(".neon.tech")) {
    throw Object.assign(new Error("Unconfirmed authentication database target."), { code: "TARGET_MISMATCH" });
  }
  const pool = new Pool({ ...options, max: 1, connectionTimeoutMillis: 15000 });
  try {
    stage = "connect-with-validated-tls";
    const client = await pool.connect();
    try {
      stage = "inspect-read-only-schema";
      await client.query("BEGIN READ ONLY");
      await client.query("SET LOCAL statement_timeout = '8s'");
      await client.query("SET LOCAL lock_timeout = '2s'");
      const { rows: [targetStatus] } = await client.query(`SELECT current_database() AS database_name, current_user AS role,
        current_setting('transaction_read_only') = 'on' AS read_only,
        COALESCE((SELECT ssl FROM pg_catalog.pg_stat_ssl WHERE pid = pg_backend_pid()), false) AS server_connection_tls`);
      targetStatus.client_tls_verified = client.connection.stream.encrypted === true && client.connection.stream.authorized === true;
      if (targetStatus.database_name !== expectedDatabase || !targetStatus.read_only || !targetStatus.client_tls_verified) {
        throw Object.assign(new Error("Unexpected database, transaction mode, or TLS status."), { code: "UNVERIFIED_CONNECTION" });
      }
      const tables = ['users', 'customer_profiles', 'user_auth_providers', 'better_auth_user_mappings',
        'revoked_auth_sessions', 'direct_social_google_challenges', 'direct_social_consumed_credentials'];
      const { rows: columns } = await client.query(`SELECT table_name, column_name, data_type
        FROM information_schema.columns WHERE table_schema = 'public' AND table_name = ANY($1)
        ORDER BY table_name, ordinal_position`, [tables]);
      const { rows: constraints } = await client.query(`SELECT relname AS table_name, conname AS name,
        contype AS type, convalidated AS validated, pg_get_constraintdef(c.oid) AS definition
        FROM pg_catalog.pg_constraint c JOIN pg_catalog.pg_class t ON t.oid = c.conrelid
        JOIN pg_catalog.pg_namespace n ON n.oid = t.relnamespace
        WHERE n.nspname = 'public' AND t.relname = ANY($1) AND contype IN ('p', 'u', 'f')
        ORDER BY relname, conname`, [tables]);
      const { rows: [collisions] } = await client.query(`SELECT count(*)::int AS canonical_email_collision_groups
        FROM (SELECT 1 FROM public.users WHERE email IS NOT NULL GROUP BY lower(btrim(email)) HAVING count(*) > 1) AS duplicates`);
      const { rows: profileIssues } = await client.query(`SELECT count(*)::int AS customers_with_duplicate_profiles
        FROM (SELECT user_id FROM public.customer_profiles GROUP BY user_id HAVING COUNT(*) > 1) AS duplicates`);
      const { rows: indexes } = await client.query(`SELECT ci.relname AS name, i.indisvalid AS valid, i.indisunique AS unique
        FROM pg_catalog.pg_index i JOIN pg_catalog.pg_class ci ON ci.oid = i.indexrelid
        WHERE i.indrelid = 'public.users'::regclass AND ci.relname = 'users_fitpod_canonical_email_unique'`);
      const { rows: triggers } = await client.query(`SELECT relname AS table_name, tgname AS name, tgenabled AS enabled,
        pg_get_triggerdef(g.oid) AS definition
        FROM pg_catalog.pg_trigger g JOIN pg_catalog.pg_class r ON r.oid = g.tgrelid
        JOIN pg_catalog.pg_namespace n ON n.oid = r.relnamespace
        WHERE n.nspname = 'public' AND r.relname = ANY($1) AND NOT tgisinternal`, [tables]);
      const { rows: [migrationAccess] } = await client.query(`SELECT
        has_schema_privilege('public', 'CREATE') AS can_create,
        pg_has_role((SELECT relowner FROM pg_class WHERE oid = 'public.users'::regclass), 'USAGE') AS owns_users,
        pg_has_role((SELECT relowner FROM pg_class WHERE oid = 'public.user_auth_providers'::regclass), 'USAGE') AS owns_providers`);
      await client.query("ROLLBACK");
      console.info(JSON.stringify({ targetStatus, columns, constraints, collisions, profileIssues, indexes, triggers, migrationAccess }, null, 2));
    } finally {
      client.release(true);
    }
  } finally {
    await pool.end();
  }
}

main().catch(error => {
  console.error("Authentication schema preflight failed", {
    stage, code: error.code || (/timeout/i.test(error.message) ? "TIMEOUT" : "UNCLASSIFIED"),
  });
  process.exitCode = 1;
});
