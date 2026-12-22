BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '25s';
SELECT pg_advisory_xact_lock(46190, 0);
DO $$
DECLARE branch text := current_setting('neon.branch_id', true);
BEGIN
  IF current_setting('fitpod.shared_staff_sha256', true) IS NULL
     OR current_setting('fitpod.shared_staff_sha256', true) !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'Run the checksum-pinned Staff migration runner';
  END IF;
  IF current_setting('fitpod.shared_staff_target', true) = 'production' THEN
    IF current_database() <> 'fitpod_db' OR branch IS DISTINCT FROM 'br-green-sunset-ao1gag58'
       OR pg_is_in_recovery() OR current_setting('fitpod.shared_staff_production_approval', true)
         IS DISTINCT FROM 'fitpod_db:production:staff-migration' THEN
      RAISE EXCEPTION 'Shared Staff migration target or approval mismatch';
    END IF;
  ELSIF current_setting('fitpod.shared_staff_target', true) = 'disposable' THEN
    IF inet_server_addr() IS DISTINCT FROM '127.0.0.1'::inet OR current_user <> 'fitpod_fixture'
       OR current_database() <> 'postgres' OR nullif(branch,'') IS NOT NULL
       OR current_setting('data_directory') !~ 'fitpod-staff-session-test-' THEN
      RAISE EXCEPTION 'Disposable Staff migration identity mismatch';
    END IF;
  ELSE
    RAISE EXCEPTION 'Shared Staff migration target missing';
  END IF;
END $$;

LOCK TABLE public.roles, public.permissions, public.role_permissions IN SHARE ROW EXCLUSIVE MODE;
DO $$
BEGIN
  IF EXISTS (SELECT FROM public.fitpod_staff_activation WHERE staff_api OR expanded_authorization OR management_reads OR expanded_writers)
     OR NOT EXISTS (
       SELECT FROM public.fitpod_staff_schema_history
       WHERE migration_id = 'staff_cafe_order_rbac'
         AND sha256 = '923eeffd446c8f75ad506849bfee287e1dc325cb67feb40289135f3095b3f7d3'
         AND rolled_back_at IS NULL
     )
     OR (SELECT count(*) FROM public.permissions
         WHERE code IN ('cafe.orders.accept', 'cafe.orders.reject')
           AND module = 'cafe' AND is_active AND deactivated_at IS NULL
           AND is_operationally_assignable) <> 2
     OR (SELECT count(*) FROM public.role_permissions rp
         JOIN public.permissions p ON p.id = rp.permission_id
         JOIN public.roles r ON r.id = rp.role_id
         WHERE p.code IN ('cafe.orders.accept', 'cafe.orders.reject')
           AND r.code = 'CAFE_OPERATOR') <> 2
     OR EXISTS (
       SELECT FROM public.role_permissions rp
       JOIN public.permissions p ON p.id = rp.permission_id
       JOIN public.roles r ON r.id = rp.role_id
       WHERE p.code IN ('cafe.orders.accept', 'cafe.orders.reject')
         AND r.code <> 'CAFE_OPERATOR'
     ) THEN
    RAISE EXCEPTION 'Café order RBAC rollback prerequisites or target state mismatch';
  END IF;
END $$;

DELETE FROM public.role_permissions
 WHERE permission_id IN (SELECT id FROM public.permissions WHERE code IN ('cafe.orders.accept', 'cafe.orders.reject'));
DELETE FROM public.permissions WHERE code IN ('cafe.orders.accept', 'cafe.orders.reject');
UPDATE public.fitpod_staff_schema_history
   SET rolled_back_at = clock_timestamp(),
       rollback_sha256 = current_setting('fitpod.shared_staff_sha256')
 WHERE migration_id = 'staff_cafe_order_rbac';
COMMIT;
