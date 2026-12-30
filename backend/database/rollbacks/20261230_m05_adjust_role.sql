BEGIN;
SET LOCAL lock_timeout='4s';
DO $guard$
BEGIN
  IF NOT ((current_database()='postgres' AND current_user='fitpod_fixture'
           AND inet_server_addr()='127.0.0.1'::inet)
       OR (current_database()='fitpod_db'
           AND coalesce(current_setting('neon.branch_id',true),'')='br-green-sunset-ao1gag58'
           AND current_setting('fitpod.m05_approval',true) IS NOT DISTINCT FROM 'rollback-adjust-role')) THEN
    RAISE EXCEPTION 'M05 target or approval mismatch';
  END IF;
END $guard$;
DO $$
DECLARE rid uuid; pid uuid;
BEGIN
  SELECT id INTO STRICT rid FROM public.roles WHERE code='INVENTORY_OPERATOR' AND is_active AND NOT is_system FOR UPDATE;
  SELECT id INTO STRICT pid FROM public.permissions WHERE code='inventory.stock.adjust' AND is_active AND is_operationally_assignable FOR UPDATE;
  DELETE FROM public.role_permissions WHERE role_id=rid AND permission_id=pid;
  IF NOT FOUND THEN RAISE EXCEPTION 'Adjustment grant absent'; END IF;
END $$;
COMMIT;
