BEGIN READ ONLY;
DO $guard$
BEGIN
  IF current_database()<>'fitpod_db' OR current_setting('neon.branch_id',true) IS DISTINCT FROM 'br-late-frost-aowmpi1h'
    OR current_user<>'neondb_owner' OR session_user<>'neondb_owner' THEN
    RAISE EXCEPTION 'Wrong qualification target';
  END IF;
END
$guard$;
SELECT current_database() AS db,current_setting('neon.branch_id') AS branch,current_user AS owner,
  clock_timestamp() AS observed_at,pg_current_wal_lsn() AS recovery_lsn,
  to_regclass('public.fitpod_admin_approval') IS NULL AS approval_absent,
  to_regclass('public.fitpod_admin_lifecycle_audit_read') IS NOT NULL AS lifecycle_present;
SELECT r.code,array_agg(p.code ORDER BY p.code COLLATE "C") AS effective_grants
  FROM public.roles r JOIN public.role_permissions rp ON rp.role_id=r.id JOIN public.permissions p ON p.id=rp.permission_id
  WHERE r.code IN ('SUPER_ADMIN','SYSTEM_ADMIN') AND r.code=r.name AND r.is_active AND r.is_system
    AND p.is_active AND NOT p.is_operationally_assignable AND p.module='admin' GROUP BY r.code;
SELECT c.relname,t.tgname,t.tgenabled FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid
  WHERE t.tgname IN ('fitpod_admin_setup_guard','fitpod_guard_super_admin','fitpod_retire_admin_access','fitpod_admin_lifecycle_keep_revoked');
SELECT t.role,
  has_function_privilege(t.role,'public.fitpod_change_admin_role(uuid,uuid,text,text)','EXECUTE') AS legacy_execute,
  has_function_privilege(t.role,'public.fitpod_admin_setup_actor(uuid,uuid)','EXECUTE') AS verifier_execute,
  has_table_privilege(t.role,'public.users','TRUNCATE') AS truncate_users
  FROM (VALUES ('fitpod_shared_runtime'),('fitpod_staff_app'),('fitpod_admin_setup_runtime')) AS t(role);
SELECT public.fitpod_admin_writer_isolated() AS writer_isolated;
ROLLBACK;
