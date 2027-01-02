BEGIN;
SET LOCAL lock_timeout = '4s';
SET LOCAL statement_timeout = '30s';
SELECT pg_advisory_xact_lock(46190,1);
DO $guard$
BEGIN
  IF ((current_database()='postgres' AND current_user='fitpod_fixture'
         AND inet_server_addr()='127.0.0.1'::inet)
      OR (current_database()='fitpod_db' AND session_user=current_user AND current_user='neondb_owner'
         AND current_setting('neon.branch_id',true)='br-green-sunset-ao1gag58'
         AND current_setting('fitpod.team_integration_approval',true) IS NOT DISTINCT FROM 'rollback-cafe-staff-union')) IS NOT TRUE THEN
    RAISE EXCEPTION 'Wrong target, owner or approval';
  END IF;
END $guard$;
LOCK TABLE public.roles,public.permissions,public.role_permissions,public.staff_roles,public.staff_profiles IN SHARE ROW EXCLUSIVE MODE;
DO $preflight$
DECLARE cafe_staff_id uuid;
BEGIN
  SELECT id INTO STRICT cafe_staff_id FROM public.roles WHERE code='CAFE_STAFF' AND NOT is_system;
  IF EXISTS (SELECT FROM public.staff_roles WHERE role_id=cafe_staff_id)
    OR EXISTS (SELECT FROM public.staff_profiles WHERE role_id=cafe_staff_id) THEN
    RAISE EXCEPTION 'Restore authorized Staff assignments before removing the union';
  END IF;
  IF (SELECT count(*) FROM public.role_permissions WHERE role_id=cafe_staff_id) <> 28
    OR EXISTS (
      SELECT permission_id FROM public.role_permissions WHERE role_id=cafe_staff_id
      EXCEPT
      SELECT rp.permission_id FROM public.role_permissions rp JOIN public.roles r ON r.id=rp.role_id
      WHERE r.code IN ('CAFE_OPERATOR','INVENTORY_OPERATOR')
    ) THEN
    RAISE EXCEPTION 'CAFE_STAFF grants changed since cutover';
  END IF;
  DELETE FROM public.role_permissions WHERE role_id=cafe_staff_id;
END $preflight$;
DROP TRIGGER fitpod_staff_runtime_write_scope ON public.staff_roles;
CREATE TRIGGER fitpod_staff_runtime_write_scope BEFORE INSERT OR DELETE ON public.staff_roles
FOR EACH ROW EXECUTE FUNCTION public.fitpod_staff_runtime_write_scope();
DROP FUNCTION public.fitpod_staff_runtime_assignment_scope();
COMMIT;
