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

-- Provision only a fresh inventory schema. Existing installations are left intact.
CREATE SCHEMA m05_demo;

CREATE TABLE m05_demo.raw_materials (
  id text PRIMARY KEY,
  name text NOT NULL UNIQUE,
  category text NOT NULL,
  unit text NOT NULL CHECK (unit IN ('g', 'ml', 'pcs')),
  unit_cost numeric(12,3) NOT NULL CHECK (unit_cost > 0)
);
CREATE TABLE m05_demo.stock (
  material_id text PRIMARY KEY REFERENCES m05_demo.raw_materials(id),
  quantity numeric(12,3) NOT NULL CHECK (quantity >= 0),
  minimum numeric(12,3) NOT NULL CHECK (minimum >= 0)
);
CREATE TABLE m05_demo.recipes (
  id text PRIMARY KEY,
  name text NOT NULL UNIQUE,
  category text NOT NULL
);
CREATE TABLE m05_demo.recipe_items (
  recipe_id text REFERENCES m05_demo.recipes(id),
  material_id text REFERENCES m05_demo.raw_materials(id),
  quantity numeric(12,3) NOT NULL CHECK (quantity > 0),
  PRIMARY KEY (recipe_id, material_id)
);

CREATE TABLE m05_demo.movements (
  id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  material_id text NOT NULL REFERENCES m05_demo.raw_materials(id),
  kind text NOT NULL CHECK (kind IN ('purchase','order','wastage')),
  reference text NOT NULL,
  occurred_at timestamp NOT NULL,
  quantity numeric(12,3) NOT NULL CHECK (
    (kind = 'purchase' AND quantity > 0) OR (kind <> 'purchase' AND quantity < 0)
  ),
  detail text NOT NULL,
  UNIQUE (kind, reference, material_id)
);

COMMENT ON SCHEMA m05_demo IS 'FitPod staff_inventory_isolated 20261222';
COMMIT;
