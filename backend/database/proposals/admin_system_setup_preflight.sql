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
  to_regclass('public.fitpod_administrator_audit_read') IS NOT NULL AS historical_view_exists,
  to_regclass('public.fitpod_admin_setup') IS NULL AS setup_schema_absent;
SELECT rolname,rolcanlogin,rolinherit,rolsuper,rolcreatedb,rolcreaterole,rolreplication,rolbypassrls,
  (SELECT count(*) FROM pg_auth_members WHERE member=r.oid) AS outbound,
  (SELECT count(*) FROM pg_auth_members WHERE roleid=r.oid) AS inbound
  FROM pg_roles r WHERE rolname IN ('fitpod_admin_setup_runtime','fitpod_shared_runtime','fitpod_staff_app');
SELECT pg_get_userbyid(m.roleid) AS granted_role,pg_get_userbyid(m.member) AS member,
  pg_get_userbyid(m.grantor) AS grantor,m.admin_option,m.inherit_option,m.set_option,
  m.roleid=to_regrole('fitpod_admin_setup_runtime') AND m.member='neondb_owner'::regrole
    AND m.grantor=10 AND m.admin_option AND NOT m.inherit_option AND NOT m.set_option AS approved_creator_edge
  FROM pg_auth_members m WHERE to_regrole('fitpod_admin_setup_runtime') IN (m.roleid,m.member);
SELECT has_function_privilege('fitpod_shared_runtime','public.fitpod_change_admin_role(uuid,uuid,text,text)','EXECUTE')
  AS shared_legacy_execute,
  has_function_privilege('fitpod_staff_app','public.fitpod_change_admin_role(uuid,uuid,text,text)','EXECUTE')
  AS staff_legacy_execute;
SELECT r.code,array_agg(p.code ORDER BY p.code COLLATE "C") AS effective_grants
  FROM public.roles r JOIN public.role_permissions rp ON rp.role_id=r.id JOIN public.permissions p ON p.id=rp.permission_id
  WHERE r.code IN ('SUPER_ADMIN','SYSTEM_ADMIN') AND r.name=r.code AND r.is_active AND r.is_system
    AND p.is_active AND NOT p.is_operationally_assignable AND p.module='admin'
  GROUP BY r.code ORDER BY r.code;
SELECT n.nspname,p.oid::regprocedure AS callable_definer
  FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
  WHERE p.prosecdef AND n.nspname NOT IN ('pg_catalog','information_schema')
    AND has_function_privilege(to_regrole('fitpod_admin_setup_runtime'),p.oid,'EXECUTE')
  ORDER BY 1,2;
ROLLBACK;
