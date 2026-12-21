BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;
SET LOCAL statement_timeout='8s';
SET LOCAL lock_timeout='1s';
SELECT current_database() AS database, current_setting('neon.branch_id',true) AS branch,
       current_setting('transaction_read_only') AS read_only, version() AS server_version;
SELECT to_regclass('public.staff_roles') AS expanded_assignments,
       to_regclass('public.staff_sessions') AS existing_admin_sessions,
       to_regclass('public.fitpod_staff_schema_history') AS staff_migration_history,
       to_regclass('public.staff_portal_sessions') AS staff_portal_sessions,
       to_regclass('public.staff_management_audit') AS staff_management_audit,
       to_regrole('fitpod_staff_runtime') AS deployment_group;
SELECT c.relname, con.conname, pg_get_constraintdef(con.oid) AS definition
FROM pg_constraint con JOIN pg_class c ON c.oid=con.conrelid
WHERE c.oid IN ('public.roles'::regclass,'public.staff_profiles'::regclass,'public.staff_sessions'::regclass)
  AND con.conname IN ('roles_name_check','roles_admin_metadata_check','staff_profiles_role_id_fkey','staff_sessions_admin_scope_check');
SELECT count(*) FILTER (WHERE NOT granted) AS waiting,
       count(*) FILTER (WHERE granted AND mode NOT IN ('AccessShareLock','RowShareLock')) AS writes_or_ddl
FROM pg_locks WHERE pid IS DISTINCT FROM pg_backend_pid()
  AND relation IN ('public.users'::regclass,'public.roles'::regclass,'public.staff_profiles'::regclass,'public.cafe_items'::regclass);
ROLLBACK;
