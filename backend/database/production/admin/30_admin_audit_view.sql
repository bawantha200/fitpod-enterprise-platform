BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';
DO $guard$
BEGIN
  IF current_database() <> 'fitpod_db'
     OR current_setting('neon.branch_id', true) IS DISTINCT FROM 'br-green-sunset-ao1gag58'
     OR current_user <> 'neondb_owner' OR session_user <> 'neondb_owner' THEN
    RAISE EXCEPTION 'Wrong production database, branch or execution role';
  END IF;
  IF to_regclass('public.staff_management_audit') IS NULL THEN
    RAISE EXCEPTION 'Administrator audit source is missing';
  END IF;
  IF to_regclass('public.fitpod_administrator_audit_read') IS NOT NULL THEN
    RAISE EXCEPTION 'Administrator audit view already exists';
  END IF;
END
$guard$;
CREATE VIEW public.fitpod_administrator_audit_read WITH (security_barrier = true) AS
  SELECT a.actor_id, a.target_id, a.action, a.occurred_at, a.correlation_id
  FROM public.staff_management_audit a
  WHERE a.action IN ('admin.phase02.cutover', 'admin.operator_bootstrap', 'admin.role_changed')
    AND EXISTS (
      SELECT FROM public.users u
      JOIN public.staff_profiles sp ON sp.user_id = u.id
      JOIN public.roles r ON r.id = sp.role_id
      JOIN public.staff_roles sr ON sr.staff_profile_id = sp.id AND sr.role_id = r.id
      WHERE u.id = a.target_id AND u.user_type = 'STAFF' AND u.deleted_at IS NULL
        AND r.name = r.code AND r.code IN ('SUPER_ADMIN', 'SYSTEM_ADMIN')
        AND r.is_system AND r.is_active
    );
REVOKE ALL ON public.fitpod_administrator_audit_read FROM PUBLIC, fitpod_staff_app, fitpod_shared_runtime;
GRANT SELECT ON public.fitpod_administrator_audit_read TO fitpod_shared_runtime;
COMMIT;
