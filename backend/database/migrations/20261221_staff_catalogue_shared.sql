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

LOCK TABLE public.roles,public.permissions,public.role_permissions IN SHARE ROW EXCLUSIVE MODE;
DO $$
BEGIN
  IF EXISTS (SELECT FROM public.fitpod_staff_activation WHERE staff_api OR expanded_authorization OR management_reads OR expanded_writers) THEN
    RAISE EXCEPTION 'Staff activation must be disabled';
  END IF;
  IF NOT EXISTS (SELECT FROM public.fitpod_staff_schema_history WHERE migration_id='staff_management_shared' AND rolled_back_at IS NULL)
     OR EXISTS (SELECT FROM public.fitpod_staff_schema_history WHERE migration_id='staff_catalogue_shared')
     OR EXISTS (SELECT FROM public.roles WHERE code NOT IN ('ADMIN','CAFE_STAFF'))
     OR EXISTS (SELECT FROM public.permissions) OR EXISTS (SELECT FROM public.role_permissions) THEN
    RAISE EXCEPTION 'Catalogue seed requires a verified empty legacy expansion';
  END IF;
END $$;
INSERT INTO public.permissions(code,module,display_name,description,is_operationally_assignable) VALUES
  ('cafe.menu.read','cafe','Read operational menu','Read catalogue information needed for service or recipes.',true),
  ('cafe.menu.set_availability','cafe','Set item availability','Change stock-facing availability without editing catalogue, prices or descriptions.',true),
  ('cafe.categories.read','cafe','Read Café categories','Read operational catalogue categories.',true),
  ('cafe.orders.read','cafe','Read operational orders','Read the authorized operational queue and its order details.',true),
  ('cafe.orders.create_walk_in','cafe','Create walk-in order','Record an authorized staff walk-in order.',true),
  ('cafe.orders.prepare','cafe','Start order preparation','Move an eligible order into preparation.',true),
  ('cafe.orders.mark_ready','cafe','Mark order ready','Mark an eligible order ready for handover.',true),
  ('cafe.orders.complete','cafe','Complete order','Record handover of an eligible order.',true),
  ('inventory.stock.read','inventory','Read stock','Read stock levels within the operational scope.',true),
  ('inventory.movements.read','inventory','Read stock movements','Read scoped stock movement history.',true),
  ('inventory.alerts.read','inventory','Read inventory alerts','Read stock and expiry alerts.',true),
  ('inventory.alerts.acknowledge','inventory','Acknowledge inventory alert','Acknowledge an inventory alert without adjusting stock.',true),
  ('inventory.materials.read','inventory','Read raw materials','Read raw material records.',true),
  ('inventory.materials.create','inventory','Create raw material','Create a raw material record.',true),
  ('inventory.materials.update','inventory','Update raw material','Edit a raw material record.',true),
  ('inventory.recipes.read','inventory','Read recipes','Read operational recipe and ingredient quantities.',true),
  ('inventory.recipes.create','inventory','Create recipe','Create a recipe with its ingredients.',true),
  ('inventory.recipes.update','inventory','Update recipe','Edit recipe ingredients and quantities.',true),
  ('inventory.purchases.read','inventory','Read purchases','Read authorized purchase history.',true),
  ('inventory.purchases.record','inventory','Record purchase','Record a purchase and its associated stock movement.',true),
  ('inventory.waste.read','inventory','Read wastage','Read authorized waste history.',true),
  ('inventory.waste.record','inventory','Record wastage','Record wastage and its associated stock movement.',true),
  ('operations.cafe_reports.read','operations','Read Café operations reports','Read scoped queue and workload metrics.',true),
  ('operations.inventory_reports.read','operations','Read inventory operations reports','Read scoped stock, usage, purchases and waste reports.',true);
INSERT INTO public.roles(name,code,display_name) VALUES
  ('CAFE_OPERATOR','CAFE_OPERATOR','Café Operator'),
  ('INVENTORY_OPERATOR','INVENTORY_OPERATOR','Inventory Operator');
WITH expected(role_code,permission_code) AS (VALUES
  ('CAFE_OPERATOR','cafe.menu.read'),
  ('CAFE_OPERATOR','cafe.menu.set_availability'),
  ('CAFE_OPERATOR','cafe.categories.read'),
  ('CAFE_OPERATOR','cafe.orders.read'),
  ('CAFE_OPERATOR','cafe.orders.create_walk_in'),
  ('CAFE_OPERATOR','cafe.orders.prepare'),
  ('CAFE_OPERATOR','cafe.orders.mark_ready'),
  ('CAFE_OPERATOR','cafe.orders.complete'),
  ('INVENTORY_OPERATOR','inventory.stock.read'),
  ('INVENTORY_OPERATOR','inventory.movements.read'),
  ('INVENTORY_OPERATOR','inventory.alerts.read'),
  ('INVENTORY_OPERATOR','inventory.alerts.acknowledge'),
  ('INVENTORY_OPERATOR','inventory.materials.read'),
  ('INVENTORY_OPERATOR','inventory.materials.create'),
  ('INVENTORY_OPERATOR','inventory.materials.update'),
  ('INVENTORY_OPERATOR','inventory.recipes.read'),
  ('INVENTORY_OPERATOR','inventory.recipes.create'),
  ('INVENTORY_OPERATOR','inventory.recipes.update'),
  ('INVENTORY_OPERATOR','inventory.purchases.read'),
  ('INVENTORY_OPERATOR','inventory.purchases.record'),
  ('INVENTORY_OPERATOR','inventory.waste.read'),
  ('INVENTORY_OPERATOR','inventory.waste.record'),
  ('CAFE_OPERATOR','operations.cafe_reports.read'),
  ('INVENTORY_OPERATOR','operations.inventory_reports.read')
)
INSERT INTO public.role_permissions(role_id,permission_id)
SELECT r.id,p.id FROM expected e JOIN public.roles r ON r.code=e.role_code JOIN public.permissions p ON p.code=e.permission_code;
INSERT INTO public.fitpod_staff_schema_history(migration_id,sha256)
VALUES ('staff_catalogue_shared',current_setting('fitpod.shared_staff_sha256'));
COMMIT;
