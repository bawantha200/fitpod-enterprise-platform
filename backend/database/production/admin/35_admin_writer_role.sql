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
  IF EXISTS (SELECT FROM pg_roles WHERE rolname='fitpod_admin_setup_runtime') THEN
    RAISE EXCEPTION 'Administrator writer role already exists';
  END IF;
END
$guard$;
CREATE ROLE fitpod_admin_setup_runtime
  NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE
  NOREPLICATION NOBYPASSRLS CONNECTION LIMIT 2;
ALTER ROLE fitpod_admin_setup_runtime SET search_path = pg_catalog, pg_temp;
REVOKE ALL ON SCHEMA public FROM fitpod_admin_setup_runtime;
COMMIT;
