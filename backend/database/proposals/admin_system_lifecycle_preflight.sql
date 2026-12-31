BEGIN READ ONLY;
DO $guard$
BEGIN
  IF current_database()<>'fitpod_db' OR current_setting('neon.branch_id',true) IS DISTINCT FROM 'br-late-frost-aowmpi1h'
    OR current_user<>'neondb_owner' OR session_user<>'neondb_owner' THEN
    RAISE EXCEPTION 'Wrong qualification target';
  END IF;
END
$guard$;
SELECT current_database() AS database,current_setting('neon.branch_id') AS branch,
  current_user AS execution_role,clock_timestamp() AS observed_at,pg_current_wal_lsn() AS recovery_lsn,
  to_regclass('public.fitpod_admin_setup_status_read') IS NOT NULL AS setup_present,
  to_regclass('public.fitpod_admin_lifecycle_audit') IS NULL AS lifecycle_absent,
  (SELECT format_type(atttypid,atttypmod) FROM pg_attribute
   WHERE attrelid='public.users'::regclass AND attname='account_status') AS account_status_type;
SELECT c.relname,t.tgname,t.tgenabled FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid
  WHERE t.tgname IN ('fitpod_admin_setup_guard','fitpod_guard_super_admin','fitpod_retire_admin_access',
    'staff_portal_account_change','fitpod_admin_lifecycle_keep_revoked')
  ORDER BY c.relname,t.tgname;
SELECT r.code,array_agg(p.code ORDER BY p.code COLLATE "C") AS effective_grants
  FROM public.roles r JOIN public.role_permissions rp ON rp.role_id=r.id JOIN public.permissions p ON p.id=rp.permission_id
  WHERE r.code IN ('SUPER_ADMIN','SYSTEM_ADMIN') AND r.code=r.name AND r.is_active AND r.is_system
    AND p.is_active AND NOT p.is_operationally_assignable AND p.module='admin'
  GROUP BY r.code;
SELECT t.role_name,
  has_function_privilege(t.role_name,'public.fitpod_change_admin_role(uuid,uuid,text,text)','EXECUTE') AS legacy_execute,
  has_function_privilege(t.role_name,'public.fitpod_admin_setup_authorize(uuid,uuid,text,jsonb)','EXECUTE') AS setup_authorize,
  has_table_privilege(t.role_name,'public.users','TRUNCATE') AS truncate_users,
  has_table_privilege(t.role_name,'public.staff_sessions','TRUNCATE') AS truncate_sessions
  FROM (VALUES ('fitpod_shared_runtime'),('fitpod_staff_app'),('fitpod_admin_setup_runtime')) AS t(role_name);
SELECT public.fitpod_admin_writer_isolated() AS writer_isolated;
ROLLBACK;
