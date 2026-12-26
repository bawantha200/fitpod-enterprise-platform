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

DO $$
BEGIN
  IF obj_description('m05_demo'::regnamespace, 'pg_namespace') IS DISTINCT FROM
     'FitPod staff_inventory_isolated 20261222' THEN
    RAISE EXCEPTION 'Inventory schema was not created by this migration';
  END IF;
END $$;

LOCK TABLE m05_demo.raw_materials, m05_demo.stock, m05_demo.recipes,
  m05_demo.recipe_items, m05_demo.movements IN ACCESS EXCLUSIVE MODE;
DO $$
BEGIN
  IF EXISTS (SELECT FROM m05_demo.raw_materials) OR EXISTS (SELECT FROM m05_demo.recipes)
     OR EXISTS (SELECT FROM m05_demo.stock) OR EXISTS (SELECT FROM m05_demo.recipe_items)
     OR EXISTS (SELECT FROM m05_demo.movements) THEN
    RAISE EXCEPTION 'Refusing to remove populated inventory tables';
  END IF;
END $$;
DROP TABLE m05_demo.movements, m05_demo.recipe_items, m05_demo.stock;
DROP TABLE m05_demo.recipes, m05_demo.raw_materials;
DROP SCHEMA m05_demo RESTRICT;
COMMIT;
