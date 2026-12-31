BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;
SET LOCAL statement_timeout = '10s';
SELECT current_database() AS database, current_setting('neon.branch_id', true) AS branch,
       current_user AS execution_role;
SELECT code, count(*) AS permission_count FROM public.permissions
 WHERE code LIKE 'admin.%' GROUP BY code ORDER BY code;
SELECT r.code, count(rp.permission_id) AS grant_count
FROM public.roles r LEFT JOIN public.role_permissions rp ON rp.role_id=r.id
WHERE r.code IN ('SUPER_ADMIN','SYSTEM_ADMIN') GROUP BY r.code;
SELECT has_table_privilege('fitpod_shared_runtime','public.fitpod_administrator_audit_read','SELECT') AS audit_select,
       has_schema_privilege('fitpod_admin_setup_runtime','public','CREATE') AS writer_schema_create,
       has_function_privilege('fitpod_admin_setup_runtime','public.fitpod_change_admin_role(uuid,uuid,text,text)','EXECUTE') AS legacy_execute;
DO $verify$
BEGIN
  IF current_database() <> 'fitpod_db'
     OR current_setting('neon.branch_id', true) IS DISTINCT FROM 'br-green-sunset-ao1gag58'
     OR current_user <> 'neondb_owner' OR session_user <> 'neondb_owner' THEN
    RAISE EXCEPTION 'Wrong production target';
  END IF;
  IF NOT public.fitpod_admin_writer_isolated()
     OR NOT EXISTS (SELECT FROM pg_roles WHERE rolname='fitpod_admin_setup_runtime' AND rolconnlimit=2)
     OR (SELECT count(*) FROM pg_proc p WHERE p.pronamespace='public'::regnamespace
         AND p.prosecdef AND p.prorettype <> 'trigger'::regtype
         AND has_function_privilege('fitpod_admin_setup_runtime', p.oid, 'EXECUTE')) <> 9
     OR EXISTS (SELECT FROM unnest(ARRAY['fitpod_shared_runtime','fitpod_staff_app','fitpod_admin_setup_runtime']) t(role)
         WHERE has_function_privilege(t.role,'public.fitpod_change_admin_role(uuid,uuid,text,text)','EXECUTE')) THEN
    RAISE EXCEPTION 'Unexpected Administrator writer or legacy routine grants';
  END IF;
  IF NOT EXISTS (SELECT FROM public.fitpod_eligible_super_admins)
     OR (SELECT count(*) FROM public.role_permissions rp JOIN public.roles r ON r.id=rp.role_id WHERE r.code='SUPER_ADMIN') <> 56
     OR (SELECT count(*) FROM public.role_permissions rp JOIN public.roles r ON r.id=rp.role_id WHERE r.code='SYSTEM_ADMIN') <> 11 THEN
    RAISE EXCEPTION 'Administrator eligibility or grants differ from the approved cutover';
  END IF;
  IF NOT EXISTS (SELECT FROM pg_class WHERE oid='public.fitpod_administrator_audit_read'::regclass
      AND relowner='neondb_owner'::regrole AND reloptions @> ARRAY['security_barrier=true'])
     OR NOT has_table_privilege('fitpod_shared_runtime','public.fitpod_administrator_audit_read','SELECT')
     OR EXISTS (SELECT FROM pg_class c CROSS JOIN LATERAL aclexplode(c.relacl) acl
       WHERE c.oid='public.fitpod_administrator_audit_read'::regclass AND acl.grantee<>c.relowner
         AND (acl.grantee<>'fitpod_shared_runtime'::regrole OR acl.privilege_type<>'SELECT' OR acl.is_grantable)) THEN
    RAISE EXCEPTION 'Unexpected Administrator audit view privileges';
  END IF;
END
$verify$;
SELECT grantee, privilege_type FROM information_schema.role_table_grants
 WHERE table_schema='public' AND table_name='fitpod_administrator_audit_read';
ROLLBACK;
