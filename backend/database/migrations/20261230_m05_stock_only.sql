BEGIN;
SET LOCAL lock_timeout='4s';
DO $guard$
BEGIN
  IF NOT ((current_database()='postgres' AND current_user='fitpod_fixture'
           AND inet_server_addr()='127.0.0.1'::inet)
       OR (current_database()='fitpod_db'
           AND coalesce(current_setting('neon.branch_id',true),'')='br-green-sunset-ao1gag58'
           AND current_setting('fitpod.m05_approval',true) IS NOT DISTINCT FROM 'apply-stock-only')) THEN
    RAISE EXCEPTION 'M05 target or approval mismatch';
  END IF;
END $guard$;
SET LOCAL statement_timeout='10s';
SELECT pg_advisory_xact_lock(46190, 0);
DO $$
BEGIN
  IF has_column_privilege('fitpod_shared_runtime','public.raw_materials','current_quantity','UPDATE')
     OR has_any_column_privilege('fitpod_shared_runtime','public.inventory_movements','INSERT')
     OR EXISTS (SELECT FROM public.permissions WHERE code='inventory.stock.adjust')
     OR EXISTS (SELECT FROM pg_roles WHERE rolname='fitpod_shared_runtime' AND (rolsuper OR rolbypassrls))
  THEN RAISE EXCEPTION 'Unexpected existing access'; END IF;
END $$;
INSERT INTO public.permissions(code,module,display_name,description,is_operationally_assignable)
VALUES ('inventory.stock.adjust','inventory','Adjust stock',
        'Record an accountable manual stock adjustment.',true);
DO $$
DECLARE rid uuid; pid uuid;
BEGIN
  SELECT id INTO STRICT rid FROM public.roles WHERE code='INVENTORY_OPERATOR' AND is_active AND NOT is_system FOR UPDATE;
  SELECT id INTO STRICT pid FROM public.permissions WHERE code='inventory.stock.adjust' AND is_active AND is_operationally_assignable FOR UPDATE;
  IF 2<>(SELECT count(DISTINCT p.code) FROM public.role_permissions rp JOIN public.permissions p ON p.id=rp.permission_id
      WHERE rp.role_id=rid AND p.is_active AND p.is_operationally_assignable AND p.code IN ('inventory.stock.read','inventory.movements.read'))
    THEN RAISE EXCEPTION 'Missing stock read permissions'; END IF;
  INSERT INTO public.role_permissions(role_id,permission_id) VALUES(rid,pid);
END $$;
GRANT UPDATE(current_quantity) ON public.raw_materials TO fitpod_shared_runtime;
GRANT INSERT(legacy_id,material_id,kind,reference,occurred_at,quantity,detail,note,recorded_by,
  recorded_unit_cost,source_occurred_at,source_schema,source_table,source_timezone)
  ON public.inventory_movements TO fitpod_shared_runtime;
COMMIT;
