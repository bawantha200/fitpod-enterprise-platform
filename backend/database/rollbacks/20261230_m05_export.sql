BEGIN;
SET LOCAL lock_timeout='4s';
DO $guard$
BEGIN
  IF NOT ((current_database()='postgres' AND current_user='fitpod_fixture'
           AND inet_server_addr()='127.0.0.1'::inet)
       OR (current_database()='fitpod_db'
           AND coalesce(current_setting('neon.branch_id',true),'')='br-green-sunset-ao1gag58'
           AND current_setting('fitpod.m05_approval',true) IS NOT DISTINCT FROM 'rollback-export')) THEN
    RAISE EXCEPTION 'M05 target or approval mismatch';
  END IF;
END $guard$;
DO $$
BEGIN
  LOCK TABLE public.role_permissions IN SHARE MODE;
  IF EXISTS (SELECT FROM public.role_permissions rp JOIN public.permissions p ON p.id=rp.permission_id
    WHERE p.code='operations.inventory_reports.export') THEN RAISE EXCEPTION 'Remove approved assignments first'; END IF;
  DELETE FROM public.permissions WHERE code='operations.inventory_reports.export' AND module='operations'
    AND display_name='Export inventory operations reports' AND is_operationally_assignable AND is_active;
  IF NOT FOUND THEN RAISE EXCEPTION 'Permission changed or absent'; END IF;
END $$;
COMMIT;
