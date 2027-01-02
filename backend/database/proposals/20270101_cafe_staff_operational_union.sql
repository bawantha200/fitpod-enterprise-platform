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
         AND current_setting('fitpod.team_integration_approval',true) IS NOT DISTINCT FROM 'apply-cafe-staff-union')) IS NOT TRUE THEN
    RAISE EXCEPTION 'Wrong target, owner or approval';
  END IF;
END $guard$;

LOCK TABLE public.roles,public.permissions,public.role_permissions,public.staff_roles,public.staff_profiles IN SHARE ROW EXCLUSIVE MODE;
CREATE TEMP TABLE approved_operations(role_code text, permission_code text) ON COMMIT DROP;
INSERT INTO approved_operations
SELECT 'CAFE_OPERATOR', unnest(ARRAY[
  'cafe.categories.read','cafe.menu.read','cafe.menu.set_availability',
  'cafe.orders.accept','cafe.orders.reject','cafe.orders.create_walk_in','cafe.orders.read',
  'cafe.orders.prepare','cafe.orders.mark_ready','cafe.orders.complete','operations.cafe_reports.read'
])
UNION ALL
SELECT 'INVENTORY_OPERATOR', unnest(ARRAY[
  'inventory.stock.read','inventory.stock.adjust','inventory.movements.read',
  'inventory.alerts.read','inventory.alerts.acknowledge',
  'inventory.materials.read','inventory.materials.create','inventory.materials.update',
  'inventory.recipes.read','inventory.recipes.create','inventory.recipes.update',
  'inventory.purchases.read','inventory.purchases.record','inventory.waste.read','inventory.waste.record',
  'operations.inventory_reports.read','operations.inventory_reports.export',
  'cafe.orders.read','cafe.orders.prepare','cafe.orders.mark_ready','cafe.orders.complete'
]);

DO $preflight$
DECLARE cafe_staff_id uuid;
BEGIN
  SELECT id INTO STRICT cafe_staff_id FROM public.roles
    WHERE code='CAFE_STAFF' AND is_active AND NOT is_system;
  IF EXISTS (SELECT FROM public.staff_roles WHERE role_id=cafe_staff_id)
    OR EXISTS (SELECT FROM public.staff_profiles WHERE role_id=cafe_staff_id)
    OR EXISTS (SELECT FROM public.role_permissions WHERE role_id=cafe_staff_id) THEN
    RAISE EXCEPTION 'CAFE_STAFF baseline differs from the reviewed empty role';
  END IF;
  IF EXISTS (
    SELECT FROM approved_operations a
    LEFT JOIN public.roles r ON r.code=a.role_code AND r.is_active AND NOT r.is_system
    LEFT JOIN public.permissions p ON p.code=a.permission_code AND p.is_active AND p.is_operationally_assignable
    LEFT JOIN public.role_permissions rp ON rp.role_id=r.id AND rp.permission_id=p.id
    WHERE rp.role_id IS NULL
  ) OR EXISTS (
    SELECT FROM public.roles r JOIN public.role_permissions rp ON rp.role_id=r.id
    JOIN public.permissions p ON p.id=rp.permission_id
    WHERE r.code IN ('CAFE_OPERATOR','INVENTORY_OPERATOR')
      AND NOT EXISTS (SELECT FROM approved_operations a WHERE a.role_code=r.code AND a.permission_code=p.code)
  ) THEN
    RAISE EXCEPTION 'Source role grants differ from the approved operational sets';
  END IF;
END $preflight$;

INSERT INTO public.role_permissions(role_id,permission_id)
SELECT DISTINCT r.id,p.id FROM approved_operations a
JOIN public.permissions p ON p.code=a.permission_code
JOIN public.roles r ON r.code='CAFE_STAFF';

-- Only assignment writes change. The existing trigger on role_permissions still protects the managed union.
CREATE FUNCTION public.fitpod_staff_runtime_assignment_scope() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $scope$
DECLARE assigned_role uuid := CASE WHEN TG_OP='DELETE' THEN OLD.role_id ELSE NEW.role_id END;
BEGIN
  IF pg_has_role(current_user,'fitpod_staff_runtime','USAGE')
    AND current_user <> pg_get_userbyid((SELECT relowner FROM pg_class WHERE oid='public.roles'::regclass))
    AND EXISTS (SELECT FROM public.roles WHERE id=assigned_role AND (is_system OR code IN ('ADMIN','SUPER_ADMIN','SYSTEM_ADMIN'))) THEN
    RAISE EXCEPTION 'Staff runtime cannot change protected administrator assignments' USING ERRCODE='42501';
  END IF;
  IF TG_OP='DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END $scope$;
REVOKE ALL ON FUNCTION public.fitpod_staff_runtime_assignment_scope() FROM PUBLIC;
DROP TRIGGER fitpod_staff_runtime_write_scope ON public.staff_roles;
CREATE TRIGGER fitpod_staff_runtime_write_scope BEFORE INSERT OR DELETE ON public.staff_roles
FOR EACH ROW EXECUTE FUNCTION public.fitpod_staff_runtime_assignment_scope();
COMMIT;
