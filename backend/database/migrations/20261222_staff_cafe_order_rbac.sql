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
       WHERE migration_id = 'staff_catalogue_shared'
         AND sha256 = 'd96d964f27682d365da2cf5fce5c0d2ffbaae30fcaf96ab94560f20e76c76f0f'
         AND rolled_back_at IS NULL
     )
     OR EXISTS (SELECT FROM public.fitpod_staff_schema_history WHERE migration_id = 'staff_cafe_order_rbac')
     OR (SELECT count(*) FROM public.roles WHERE code = 'CAFE_OPERATOR' AND is_active AND NOT is_system) <> 1
     OR EXISTS (SELECT FROM public.permissions WHERE code IN ('cafe.orders.accept', 'cafe.orders.reject')) THEN
    RAISE EXCEPTION 'Café order RBAC migration prerequisites or target state mismatch';
  END IF;
END $$;

INSERT INTO public.permissions(code, module, display_name, description, is_operationally_assignable) VALUES
  ('cafe.orders.accept', 'cafe', 'Accept order', 'Accept an eligible incoming order.', true),
  ('cafe.orders.reject', 'cafe', 'Reject order', 'Reject an eligible incoming order with a reason.', true);
INSERT INTO public.role_permissions(role_id, permission_id)
SELECT r.id, p.id
  FROM public.roles r
  JOIN public.permissions p ON p.code IN ('cafe.orders.accept', 'cafe.orders.reject')
 WHERE r.code = 'CAFE_OPERATOR';

INSERT INTO public.fitpod_staff_schema_history(migration_id, sha256)
VALUES ('staff_cafe_order_rbac', current_setting('fitpod.shared_staff_sha256'));
COMMIT;
