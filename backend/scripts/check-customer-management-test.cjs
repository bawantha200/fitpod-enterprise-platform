// Metadata only. Refuse any target except the integrated customer test branch.
const { readTestDatabase } = require('./android-dev-test-database.cjs');
const { Client } = require('pg');
const { join } = require('node:path');
async function check() {
  require('dotenv').config({ path: join(__dirname, '../.env'), quiet: true });
  const target = readTestDatabase(process.env);
  if (
    process.env.NODE_ENV === 'production' ||
    target.database !== 'fitpod_db' ||
    target.endpoint !== 'ep-broad-math-aopbqy5h' ||
    target.expectedBranch !== 'br-empty-thunder-aomginpm'
  )
    throw new Error();
  const db = new Client({ ...target.options, connectionTimeoutMillis: 15000 });
  try {
    await db.connect();
    if (!db.connection.stream.authorized || !db.connection.stream.encrypted) throw new Error();
    await db.query("BEGIN READ ONLY; SET LOCAL statement_timeout='8s'");
    const {
      rows: [identity],
    } = await db.query(`SELECT current_database() AS name,current_setting('neon.branch_id',true) AS branch,
 current_setting('neon.endpoint_id',true) AS endpoint,current_setting('transaction_read_only') AS readonly`);
    if (
      identity.name !== target.database ||
      identity.endpoint !== target.endpoint ||
      identity.branch !== target.expectedBranch ||
      identity.readonly !== 'on'
    )
      throw new Error();
    console.log(identity);
    const tables = [
      'users',
      'customer_profiles',
      'user_auth_providers',
      'staff_profiles',
      'roles',
      'staff_management_audit',
      'customer_password_resets',
      'revoked_auth_sessions',
      'staff_roles',
      'permissions',
      'role_permissions',
    ];
    const { rows } = await db.query(
      `SELECT table_name,string_agg(column_name,',' ORDER BY ordinal_position) AS columns,
 has_table_privilege(current_user,format('public.%I',table_name),'SELECT') AS readable,
 has_table_privilege(current_user,format('public.%I',table_name),'INSERT') AS insertable,
 has_table_privilege(current_user,format('public.%I',table_name),'UPDATE') AS updatable,
 has_table_privilege(current_user,format('public.%I',table_name),'DELETE') AS deletable
 FROM information_schema.columns WHERE table_schema='public' AND table_name=ANY($1::text[]) GROUP BY table_name`,
      [tables],
    );
    console.log(
      rows,
      'Absent or inaccessible:',
      tables.filter((name) => !rows.some((row) => row.table_name === name)),
    );
    console.log(
      (
        await db.query(
          `SELECT pg_get_constraintdef(oid) AS status_constraint FROM pg_constraint WHERE conrelid='public.users'::regclass AND contype='c' AND pg_get_constraintdef(oid) LIKE '%account_status%'`,
        )
      ).rows,
    );
    await db.query('ROLLBACK');
  } finally {
    await db.end();
  }
}
check().catch((error) => {
  console.error(
    'Test metadata verification failed',
    /^[A-Z0-9_]+$/.test(error.code) ? error.code : 'configuration or identity mismatch',
  );
  process.exitCode = 1;
});
