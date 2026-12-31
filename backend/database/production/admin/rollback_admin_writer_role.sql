BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '30s';
DO $guard$
BEGIN
  IF current_database() <> 'fitpod_db'
     OR current_setting('neon.branch_id', true) IS DISTINCT FROM 'br-green-sunset-ao1gag58'
     OR current_user <> 'neondb_owner' OR session_user <> 'neondb_owner' THEN
    RAISE EXCEPTION 'Wrong production database, branch or execution role';
  END IF;
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname='fitpod_admin_setup_runtime' AND NOT rolcanlogin
    AND NOT rolsuper AND NOT rolcreaterole AND NOT rolcreatedb AND NOT rolreplication AND NOT rolbypassrls
    AND NOT rolinherit) THEN
    RAISE EXCEPTION 'Restricted Administrator writer is missing or unsafe';
  END IF;
END
$guard$;
ALTER ROLE fitpod_admin_setup_runtime NOLOGIN;
REVOKE ALL PRIVILEGES ON ALL FUNCTIONS IN SCHEMA public FROM fitpod_admin_setup_runtime;
DROP ROLE fitpod_admin_setup_runtime;
COMMIT;
