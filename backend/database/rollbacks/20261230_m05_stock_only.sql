BEGIN;
SET LOCAL lock_timeout='4s';
DO $guard$
BEGIN
  IF NOT ((current_database()='postgres' AND current_user='fitpod_fixture'
           AND inet_server_addr()='127.0.0.1'::inet)
       OR (current_database()='fitpod_db'
           AND coalesce(current_setting('neon.branch_id',true),'')='br-green-sunset-ao1gag58'
           AND current_setting('fitpod.m05_approval',true) IS NOT DISTINCT FROM 'rollback-stock-only')) THEN
    RAISE EXCEPTION 'M05 target or approval mismatch';
  END IF;
END $guard$;
SET LOCAL statement_timeout='10s';
SELECT pg_advisory_xact_lock(46190, 0);
DO $$
DECLARE rid uuid; pid uuid;
BEGIN
  SELECT id INTO STRICT rid FROM public.roles WHERE code='INVENTORY_OPERATOR' AND is_active AND NOT is_system FOR UPDATE;
  SELECT id INTO STRICT pid FROM public.permissions WHERE code='inventory.stock.adjust' AND is_active AND is_operationally_assignable FOR UPDATE;
  DELETE FROM public.role_permissions WHERE role_id=rid AND permission_id=pid;
  IF NOT FOUND THEN RAISE EXCEPTION 'Adjustment grant absent'; END IF;
END $$;
DO $$
BEGIN
  LOCK TABLE public.role_permissions IN SHARE MODE;
  IF EXISTS (SELECT FROM public.role_permissions rp JOIN public.permissions p ON p.id=rp.permission_id
    WHERE p.code='inventory.stock.adjust') THEN RAISE EXCEPTION 'Remove approved assignments first'; END IF;
  DELETE FROM public.permissions WHERE code='inventory.stock.adjust' AND module='inventory'
    AND display_name='Adjust stock' AND is_operationally_assignable AND is_active;
  IF NOT FOUND THEN RAISE EXCEPTION 'Permission changed or absent'; END IF;
END $$;
REVOKE UPDATE(current_quantity) ON public.raw_materials FROM fitpod_shared_runtime;
REVOKE INSERT(legacy_id,material_id,kind,reference,occurred_at,quantity,detail,note,recorded_by,
  recorded_unit_cost,source_occurred_at,source_schema,source_table,source_timezone)
  ON public.inventory_movements FROM fitpod_shared_runtime;
COMMIT;
