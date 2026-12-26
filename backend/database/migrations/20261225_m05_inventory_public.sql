-- M05 public-schema standardization. Prepared only; never run without the
-- approved writer freeze, recovery snapshot, source preflight and grants.
-- Execute with psql -v m05_target=production -v m05_source_schema=inventory -v m05_approval=... .
\set ON_ERROR_STOP on
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';
SELECT pg_advisory_xact_lock(46190, 5);
SELECT set_config('fitpod.m05_target', :'m05_target', true),
       set_config('fitpod.m05_source_schema', :'m05_source_schema', true),
       set_config('fitpod.m05_public_approval', :'m05_approval', true);

DO $$
DECLARE v_source_schema text := current_setting('fitpod.m05_source_schema', true);
BEGIN
  IF v_source_schema IS NULL OR v_source_schema !~ '^[a-z_][a-z0-9_]*$' OR v_source_schema <> 'inventory'
     OR (current_setting('fitpod.m05_target', true) = 'production' AND
       (current_database() <> 'fitpod_db' OR current_user <> 'neondb_owner' OR current_setting('neon.branch_id', true) IS DISTINCT FROM 'br-green-sunset-ao1gag58'
        OR pg_is_in_recovery() OR current_setting('fitpod.m05_public_approval', true)
          IS DISTINCT FROM 'fitpod_db:br-green-sunset-ao1gag58:m05-public-migration'))
     OR (current_setting('fitpod.m05_target', true) = 'disposable' AND
       (current_database() <> 'postgres' OR current_user <> 'fitpod_fixture'
        OR nullif(current_setting('neon.branch_id', true),'') IS NOT NULL
        OR current_setting('fitpod.m05_public_approval', true) IS DISTINCT FROM 'disposable:m05-public-migration'))
     OR current_setting('fitpod.m05_target', true) NOT IN ('production','disposable') THEN
    RAISE EXCEPTION 'M05 migration target, approval or source schema mismatch';
  END IF;
  IF EXISTS (SELECT FROM public.raw_materials)
     OR EXISTS (SELECT FROM public.recipe_items)
     OR EXISTS (SELECT FROM public.raw_material_purchases)
     OR EXISTS (SELECT FROM public.raw_material_waste) THEN
    RAISE EXCEPTION 'Reviewed destination tables are not empty; stop for reconciliation';
  END IF;
  IF (SELECT count(*) FROM public.cafe_items) <> 13 THEN
    RAISE EXCEPTION 'Cafe item count differs from reviewed evidence';
  END IF;
  IF EXISTS (SELECT FROM information_schema.tables WHERE table_schema='public'
             AND table_name IN ('m05_inventory_material_categories','m05_inventory_measurement_units',
               'm05_inventory_material_map','m05_inventory_recipes','m05_inventory_recipe_items',
               'm05_inventory_movements','m05_inventory_recipe_cafe_candidates','m05_inventory_migration')) THEN
    RAISE EXCEPTION 'M05 destination projection objects already exist; do not overwrite them';
  END IF;
  IF to_regclass('public.raw_materials') IS NULL OR to_regclass('public.recipe_items') IS NULL
     OR to_regclass('public.cafe_items') IS NULL THEN
    RAISE EXCEPTION 'Required public destination objects are missing';
  END IF;
  IF (SELECT data_type FROM information_schema.columns WHERE table_schema='public' AND table_name='raw_materials' AND column_name='id') <> 'uuid'
     OR (SELECT data_type FROM information_schema.columns WHERE table_schema='public' AND table_name='recipe_items' AND column_name='raw_material_id') <> 'uuid'
     OR (SELECT data_type FROM information_schema.columns WHERE table_schema='public' AND table_name='recipe_items' AND column_name='cafe_item_id') <> 'uuid'
     OR (SELECT count(*) FROM information_schema.columns WHERE table_schema='public' AND table_name='raw_materials' AND column_name IN ('id','name','unit','current_quantity','minimum_quantity','is_active')) <> 6
     OR (SELECT count(*) FROM information_schema.columns WHERE table_schema='public' AND table_name='recipe_items' AND column_name IN ('id','cafe_item_id','raw_material_id','quantity_required')) <> 4
     OR (SELECT count(*) FROM information_schema.columns WHERE table_schema='public' AND table_name='cafe_items' AND column_name IN ('id','name','deleted_at')) <> 3 THEN
    RAISE EXCEPTION 'Public destination UUID contract differs from reviewed schema';
  END IF;
END $$;

CREATE TABLE public.m05_inventory_material_categories (
  legacy_name text PRIMARY KEY CHECK (length(trim(legacy_name)) BETWEEN 1 AND 100), source_schema text NOT NULL,
  migrated_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE TABLE public.m05_inventory_measurement_units (
  legacy_name text PRIMARY KEY CHECK (length(trim(legacy_name)) BETWEEN 1 AND 24), source_schema text NOT NULL,
  migrated_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE TABLE public.m05_inventory_material_map (
  legacy_id text PRIMARY KEY, material_id uuid NOT NULL UNIQUE REFERENCES public.raw_materials(id),
  source_name text NOT NULL, source_category text NOT NULL, source_unit text NOT NULL,
  source_unit_cost numeric(12,3) NOT NULL, source_supplier text NULL,
  source_created_at timestamptz NULL, source_schema text NOT NULL,
  migrated_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE TABLE public.m05_inventory_recipes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), legacy_id text NOT NULL UNIQUE,
  name text NOT NULL, category text NOT NULL, source_schema text NOT NULL,
  migrated_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE TABLE public.m05_inventory_recipe_items (
  recipe_id uuid NOT NULL REFERENCES public.m05_inventory_recipes(id),
  legacy_material_id text NOT NULL REFERENCES public.m05_inventory_material_map(legacy_id),
  material_id uuid NOT NULL REFERENCES public.raw_materials(id),
  quantity numeric(12,3) NOT NULL CHECK (quantity > 0),
  PRIMARY KEY (recipe_id, legacy_material_id)
);
CREATE TABLE public.m05_inventory_movements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), legacy_id text NOT NULL UNIQUE,
  material_id uuid NOT NULL REFERENCES public.raw_materials(id),
  kind text NOT NULL CHECK (kind IN ('purchase','adjustment','order','wastage','usage')),
  reference text NOT NULL, occurred_at text NOT NULL,
  quantity numeric(12,3) NOT NULL, detail text NOT NULL, note text NULL, recorded_by text NULL,
  recorded_unit_cost numeric(12,3) NULL CHECK (recorded_unit_cost > 0), source_occurred_at text NOT NULL,
  source_schema text NOT NULL, source_table text NOT NULL DEFAULT 'movements',
  source_timezone text NULL, migrated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (kind, reference, material_id)
);
CREATE TABLE public.m05_inventory_recipe_cafe_candidates (
  recipe_id uuid NOT NULL REFERENCES public.m05_inventory_recipes(id),
  cafe_item_id uuid NULL REFERENCES public.cafe_items(id), candidate_name text NOT NULL,
  match_type text NOT NULL CHECK (match_type IN ('exact-name','normalized-name','unmatched')),
  approved boolean NOT NULL DEFAULT false, PRIMARY KEY (recipe_id, candidate_name)
);
CREATE TABLE public.m05_inventory_migration (
  migration_id text PRIMARY KEY, source_schema text NOT NULL,
  material_category_count integer NOT NULL, measurement_unit_count integer NOT NULL,
  material_count integer NOT NULL, stock_count integer NOT NULL, recipe_count integer NOT NULL,
  recipe_item_count integer NOT NULL, movement_count integer NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
COMMENT ON TABLE public.m05_inventory_material_categories IS 'FitPod M05 public projection 20261225';
COMMENT ON TABLE public.m05_inventory_measurement_units IS 'FitPod M05 public projection 20261225';
COMMENT ON TABLE public.m05_inventory_material_map IS 'FitPod M05 public projection 20261225';
COMMENT ON TABLE public.m05_inventory_recipes IS 'FitPod M05 public projection 20261225';
COMMENT ON TABLE public.m05_inventory_recipe_items IS 'FitPod M05 public projection 20261225';
COMMENT ON TABLE public.m05_inventory_movements IS 'FitPod M05 public projection 20261225';
COMMENT ON TABLE public.m05_inventory_recipe_cafe_candidates IS 'FitPod M05 public projection 20261225';
COMMENT ON TABLE public.m05_inventory_migration IS 'FitPod M05 public projection 20261225';

DO $migration$
DECLARE v_source_schema text := current_setting('fitpod.m05_source_schema');
BEGIN
  IF to_regclass(format('%I.material_categories', v_source_schema)) IS NULL
     OR to_regclass(format('%I.measurement_units', v_source_schema)) IS NULL
     OR to_regclass(format('%I.raw_materials', v_source_schema)) IS NULL
     OR to_regclass(format('%I.stock', v_source_schema)) IS NULL
     OR to_regclass(format('%I.recipes', v_source_schema)) IS NULL
     OR to_regclass(format('%I.recipe_items', v_source_schema)) IS NULL
     OR to_regclass(format('%I.movements', v_source_schema)) IS NULL THEN
    RAISE EXCEPTION 'M05 source table contract is incomplete';
  END IF;
  IF (SELECT count(*) FROM information_schema.columns WHERE table_schema=v_source_schema AND table_name='material_categories') <> 1
     OR (SELECT count(*) FROM information_schema.columns WHERE table_schema=v_source_schema AND table_name='measurement_units') <> 1
     OR NOT EXISTS (SELECT FROM pg_constraint c JOIN pg_attribute a ON a.attrelid=c.conrelid AND a.attnum=ANY(c.conkey)
                    WHERE c.contype='p' AND c.conrelid=to_regclass(format('%I.material_categories',v_source_schema)) AND a.attname='name')
     OR NOT EXISTS (SELECT FROM pg_constraint c JOIN pg_attribute a ON a.attrelid=c.conrelid AND a.attnum=ANY(c.conkey)
                    WHERE c.contype='p' AND c.conrelid=to_regclass(format('%I.measurement_units',v_source_schema)) AND a.attname='name')
     OR (SELECT count(*) FROM information_schema.columns WHERE table_schema=v_source_schema AND table_name='raw_materials' AND column_name IN ('id','name','category','unit','unit_cost','supplier','active','created_at')) <> 8
     OR (SELECT count(*) FROM information_schema.columns WHERE table_schema=v_source_schema AND table_name='stock' AND column_name IN ('material_id','quantity','minimum')) <> 3
     OR (SELECT count(*) FROM information_schema.columns WHERE table_schema=v_source_schema AND table_name='recipes' AND column_name IN ('id','name','category')) <> 3
     OR (SELECT count(*) FROM information_schema.columns WHERE table_schema=v_source_schema AND table_name='recipe_items' AND column_name IN ('recipe_id','material_id','quantity')) <> 3
     OR (SELECT count(*) FROM information_schema.columns WHERE table_schema=v_source_schema AND table_name='movements' AND column_name IN ('id','material_id','kind','reference','occurred_at','quantity','detail','note','recorded_by','recorded_unit_cost')) <> 10 THEN
    RAISE EXCEPTION 'M05 source columns do not match the verified inventory contract';
  END IF;
  IF (SELECT data_type FROM information_schema.columns WHERE table_schema=v_source_schema AND table_name='raw_materials' AND column_name='created_at')
       IS DISTINCT FROM 'timestamp with time zone' THEN
    RAISE EXCEPTION 'raw_materials.created_at must remain timestamptz';
  END IF;
  IF EXISTS (SELECT FROM information_schema.columns
             WHERE table_schema=v_source_schema
               AND ((table_name='raw_materials' AND column_name='unit_cost')
                 OR (table_name='stock' AND column_name IN ('quantity','minimum'))
                 OR (table_name='recipe_items' AND column_name='quantity')
                 OR (table_name='movements' AND column_name IN ('quantity','recorded_unit_cost')))
               AND (data_type <> 'numeric' OR numeric_precision IS NULL OR numeric_precision > 12 OR numeric_scale > 3)) THEN
    RAISE EXCEPTION 'M05 source numeric precision would require a lossy narrowing cast';
  END IF;
  IF EXISTS (SELECT FROM information_schema.columns
             WHERE table_schema='public' AND table_name='raw_materials'
               AND column_name IN ('current_quantity','minimum_quantity')
               AND (data_type <> 'numeric' OR numeric_precision IS NULL OR numeric_precision > 12 OR numeric_scale > 3)) THEN
    RAISE EXCEPTION 'M05 destination numeric precision is incompatible with the reviewed contract';
  END IF;
  CREATE TEMP TABLE m05_categories (legacy_name text PRIMARY KEY) ON COMMIT DROP;
  CREATE TEMP TABLE m05_units (legacy_name text PRIMARY KEY) ON COMMIT DROP;
  CREATE TEMP TABLE m05_materials (legacy_id text PRIMARY KEY, name text NOT NULL, category text NOT NULL, unit text NOT NULL,
    unit_cost numeric NOT NULL, supplier text NULL, active boolean NOT NULL, created_at timestamptz NULL) ON COMMIT DROP;
  CREATE TEMP TABLE m05_stock (legacy_id text PRIMARY KEY, quantity numeric NOT NULL, minimum numeric NOT NULL) ON COMMIT DROP;
  CREATE TEMP TABLE m05_recipes (legacy_id text PRIMARY KEY, name text NOT NULL, category text NOT NULL) ON COMMIT DROP;
  CREATE TEMP TABLE m05_recipe_items (recipe_id text NOT NULL, material_id text NOT NULL, quantity numeric NOT NULL) ON COMMIT DROP;
  CREATE TEMP TABLE m05_movements (legacy_id text PRIMARY KEY, material_id text NOT NULL, kind text NOT NULL, reference text NOT NULL,
    occurred_at text NOT NULL, quantity numeric NOT NULL, detail text NOT NULL, note text NULL, recorded_by text NULL, recorded_unit_cost numeric NULL) ON COMMIT DROP;
  EXECUTE format('INSERT INTO m05_categories SELECT c.name::text FROM %I.material_categories c', v_source_schema);
  EXECUTE format('INSERT INTO m05_units SELECT u.name::text FROM %I.measurement_units u', v_source_schema);
  EXECUTE format('INSERT INTO m05_materials SELECT r.id::text,r.name::text,r.category::text,r.unit::text,r.unit_cost,r.supplier::text,r.active::boolean,r.created_at::timestamptz FROM %I.raw_materials r', v_source_schema);
  EXECUTE format('INSERT INTO m05_stock SELECT s.material_id::text,s.quantity,s.minimum FROM %I.stock s', v_source_schema);
  EXECUTE format('INSERT INTO m05_recipes SELECT r.id::text,r.name::text,r.category::text FROM %I.recipes r', v_source_schema);
  EXECUTE format('INSERT INTO m05_recipe_items SELECT i.recipe_id::text,i.material_id::text,i.quantity FROM %I.recipe_items i', v_source_schema);
  EXECUTE format('INSERT INTO m05_movements SELECT a.id::text,a.material_id::text,a.kind::text,a.reference::text,a.occurred_at::text,a.quantity,a.detail::text,a.note::text,a.recorded_by::text,a.recorded_unit_cost FROM %I.movements a', v_source_schema);
  IF (SELECT count(*) FROM m05_categories) <> 9 OR (SELECT count(*) FROM m05_units) <> 3
     OR (SELECT count(*) FROM m05_materials) <> 13 OR (SELECT count(*) FROM m05_stock) <> 13
     OR (SELECT count(*) FROM m05_recipes) <> 5 OR (SELECT count(*) FROM m05_recipe_items) <> 15
     OR (SELECT count(*) FROM m05_movements) <> 30 THEN RAISE EXCEPTION 'M05 source counts changed from reviewed evidence'; END IF;
  IF EXISTS (SELECT FROM m05_categories WHERE length(trim(legacy_name)) NOT BETWEEN 1 AND 100)
     OR EXISTS (SELECT FROM m05_units WHERE length(trim(legacy_name)) NOT BETWEEN 1 AND 24)
     OR EXISTS (SELECT FROM m05_materials WHERE category IS NULL OR unit IS NULL OR unit_cost <= 0 OR active IS NULL)
     OR EXISTS (SELECT FROM m05_stock WHERE quantity < 0 OR minimum < 0)
     OR EXISTS (SELECT FROM m05_recipe_items WHERE quantity <= 0)
     OR EXISTS (SELECT FROM m05_materials WHERE abs(unit_cost) >= 1000000000 OR scale(unit_cost) > 3)
     OR EXISTS (SELECT FROM m05_stock WHERE abs(quantity) >= 1000000000 OR abs(minimum) >= 1000000000 OR scale(quantity) > 3 OR scale(minimum) > 3)
     OR EXISTS (SELECT FROM m05_recipe_items WHERE abs(quantity) >= 1000000000 OR scale(quantity) > 3)
     OR EXISTS (SELECT FROM m05_movements WHERE abs(quantity) >= 1000000000 OR scale(quantity) > 3
        OR (recorded_unit_cost IS NOT NULL AND (recorded_unit_cost >= 1000000000 OR scale(recorded_unit_cost) > 3)))
     OR EXISTS (SELECT FROM m05_movements WHERE kind NOT IN ('purchase','adjustment','order','wastage','usage')
        OR (kind IN ('purchase','adjustment') AND quantity <= 0)
        OR (kind IN ('order','wastage','usage') AND quantity >= 0)
        OR (recorded_unit_cost IS NOT NULL AND recorded_unit_cost <= 0)) THEN RAISE EXCEPTION 'M05 source integrity checks failed'; END IF;
  IF EXISTS (SELECT FROM m05_materials m LEFT JOIN m05_categories c ON c.legacy_name=m.category WHERE c.legacy_name IS NULL)
     OR EXISTS (SELECT FROM m05_materials m LEFT JOIN m05_units u ON u.legacy_name=m.unit WHERE u.legacy_name IS NULL)
     OR EXISTS (SELECT FROM m05_materials m LEFT JOIN m05_stock s ON s.legacy_id=m.legacy_id WHERE s.legacy_id IS NULL)
     OR EXISTS (SELECT FROM m05_stock s LEFT JOIN m05_materials m ON m.legacy_id=s.legacy_id WHERE m.legacy_id IS NULL)
     OR EXISTS (SELECT FROM m05_recipe_items i LEFT JOIN m05_recipes r ON r.legacy_id=i.recipe_id LEFT JOIN m05_materials m ON m.legacy_id=i.material_id WHERE r.legacy_id IS NULL OR m.legacy_id IS NULL)
     OR EXISTS (SELECT FROM m05_movements a LEFT JOIN m05_materials m ON m.legacy_id=a.material_id WHERE m.legacy_id IS NULL) THEN RAISE EXCEPTION 'M05 source relationship checks failed'; END IF;
  INSERT INTO public.m05_inventory_material_categories (legacy_name,source_schema)
    SELECT c.legacy_name,v_source_schema FROM m05_categories c;
  INSERT INTO public.m05_inventory_measurement_units (legacy_name,source_schema)
    SELECT u.legacy_name,v_source_schema FROM m05_units u;
  IF EXISTS (SELECT FROM m05_materials s JOIN public.raw_materials p ON lower(trim(p.name))=lower(trim(s.name))) THEN RAISE EXCEPTION 'M05 material name conflict in public.raw_materials'; END IF;
  INSERT INTO public.raw_materials (id,name,unit,current_quantity,minimum_quantity,is_active)
    SELECT gen_random_uuid(),s.name,s.unit,st.quantity::numeric(12,3),st.minimum::numeric(12,3),s.active FROM m05_materials s JOIN m05_stock st ON st.legacy_id=s.legacy_id;
  INSERT INTO public.m05_inventory_material_map
    SELECT s.legacy_id,p.id,s.name,s.category,s.unit,s.unit_cost,s.supplier,s.created_at,v_source_schema FROM m05_materials s JOIN public.raw_materials p ON p.name=s.name;
  INSERT INTO public.m05_inventory_recipes (legacy_id,name,category,source_schema) SELECT r.legacy_id,r.name,r.category,v_source_schema FROM m05_recipes r;
  INSERT INTO public.m05_inventory_recipe_items SELECT r.id,i.material_id,m.material_id,i.quantity FROM m05_recipe_items i JOIN public.m05_inventory_recipes r ON r.legacy_id=i.recipe_id JOIN public.m05_inventory_material_map m ON m.legacy_id=i.material_id;
  INSERT INTO public.m05_inventory_movements (legacy_id,material_id,kind,reference,occurred_at,quantity,detail,note,recorded_by,recorded_unit_cost,source_occurred_at,source_schema)
    SELECT a.legacy_id,m.material_id,a.kind,a.reference,a.occurred_at,a.quantity,a.detail,a.note,a.recorded_by,a.recorded_unit_cost,a.occurred_at,v_source_schema FROM m05_movements a JOIN public.m05_inventory_material_map m ON m.legacy_id=a.material_id;
  INSERT INTO public.m05_inventory_recipe_cafe_candidates(recipe_id,cafe_item_id,candidate_name,match_type)
    SELECT r.id,c.id,c.name,CASE WHEN c.name=r.name THEN 'exact-name' ELSE 'normalized-name' END
    FROM public.m05_inventory_recipes r JOIN public.cafe_items c ON c.deleted_at IS NULL AND lower(trim(c.name))=lower(trim(r.name));
  INSERT INTO public.m05_inventory_recipe_cafe_candidates(recipe_id,candidate_name,match_type)
    SELECT r.id,r.name,'unmatched' FROM public.m05_inventory_recipes r WHERE NOT EXISTS (SELECT FROM public.m05_inventory_recipe_cafe_candidates x WHERE x.recipe_id=r.id);
  IF (SELECT count(*) FROM public.m05_inventory_recipe_cafe_candidates WHERE match_type='unmatched') <> 4
     OR (SELECT count(*) FROM public.m05_inventory_recipe_cafe_candidates WHERE cafe_item_id IS NOT NULL) <> 1 THEN
    RAISE EXCEPTION 'Cafe recipe candidate evidence differs from reviewed mappings';
  END IF;
  IF (SELECT count(*) FROM public.m05_inventory_material_categories) <> 9 OR (SELECT count(*) FROM public.m05_inventory_measurement_units) <> 3
     OR (SELECT count(*) FROM public.m05_inventory_material_map) <> 13 OR (SELECT count(*) FROM public.m05_inventory_recipes) <> 5
     OR (SELECT count(*) FROM public.m05_inventory_recipe_items) <> 15 OR (SELECT count(*) FROM public.m05_inventory_movements) <> 30
     OR EXISTS (SELECT FROM m05_categories s FULL OUTER JOIN public.m05_inventory_material_categories d ON d.legacy_name=s.legacy_name
                WHERE s.legacy_name IS NULL OR d.legacy_name IS NULL OR d.source_schema IS DISTINCT FROM v_source_schema)
     OR EXISTS (SELECT FROM m05_units s FULL OUTER JOIN public.m05_inventory_measurement_units d ON d.legacy_name=s.legacy_name
                WHERE s.legacy_name IS NULL OR d.legacy_name IS NULL OR d.source_schema IS DISTINCT FROM v_source_schema)
     OR EXISTS (SELECT FROM m05_materials s FULL OUTER JOIN public.m05_inventory_material_map d ON d.legacy_id=s.legacy_id
                LEFT JOIN public.raw_materials p ON p.id=d.material_id
                WHERE s.legacy_id IS NULL OR d.legacy_id IS NULL OR p.id IS NULL OR d.source_schema IS DISTINCT FROM v_source_schema
                   OR d.source_name IS DISTINCT FROM s.name OR d.source_category IS DISTINCT FROM s.category OR d.source_unit IS DISTINCT FROM s.unit
                   OR d.source_unit_cost IS DISTINCT FROM s.unit_cost OR d.source_supplier IS DISTINCT FROM s.supplier OR d.source_created_at IS DISTINCT FROM s.created_at
                   OR p.name IS DISTINCT FROM s.name OR p.unit IS DISTINCT FROM s.unit OR p.is_active IS DISTINCT FROM s.active)
     OR EXISTS (SELECT FROM m05_stock s FULL OUTER JOIN public.m05_inventory_material_map d ON d.legacy_id=s.legacy_id
                LEFT JOIN public.raw_materials p ON p.id=d.material_id
                WHERE s.legacy_id IS NULL OR d.legacy_id IS NULL OR p.id IS NULL
                   OR p.current_quantity IS DISTINCT FROM s.quantity::numeric(12,3) OR p.minimum_quantity IS DISTINCT FROM s.minimum::numeric(12,3))
     OR EXISTS (SELECT FROM m05_recipes s FULL OUTER JOIN public.m05_inventory_recipes d ON d.legacy_id=s.legacy_id
                WHERE s.legacy_id IS NULL OR d.legacy_id IS NULL OR d.source_schema IS DISTINCT FROM v_source_schema
                   OR d.name IS DISTINCT FROM s.name OR d.category IS DISTINCT FROM s.category)
     OR EXISTS (SELECT FROM (SELECT d.*, r.legacy_id AS recipe_legacy FROM public.m05_inventory_recipe_items d
                             LEFT JOIN public.m05_inventory_recipes r ON r.id=d.recipe_id) d
                FULL OUTER JOIN m05_recipe_items s ON s.recipe_id=d.recipe_legacy AND s.material_id=d.legacy_material_id
                WHERE s.recipe_id IS NULL OR d.recipe_legacy IS NULL OR d.material_id IS NULL
                   OR d.quantity IS DISTINCT FROM s.quantity::numeric(12,3))
     OR EXISTS (SELECT FROM m05_movements s FULL OUTER JOIN public.m05_inventory_movements d ON d.legacy_id=s.legacy_id
                LEFT JOIN public.m05_inventory_material_map x ON x.legacy_id=s.material_id
                WHERE s.legacy_id IS NULL OR d.legacy_id IS NULL OR x.material_id IS NULL OR d.material_id IS DISTINCT FROM x.material_id
                   OR d.kind IS DISTINCT FROM s.kind OR d.reference IS DISTINCT FROM s.reference OR d.occurred_at IS DISTINCT FROM s.occurred_at
                   OR d.quantity IS DISTINCT FROM s.quantity::numeric(12,3) OR d.detail IS DISTINCT FROM s.detail OR d.note IS DISTINCT FROM s.note
                   OR d.recorded_by IS DISTINCT FROM s.recorded_by OR d.recorded_unit_cost IS DISTINCT FROM s.recorded_unit_cost::numeric(12,3)) THEN
    RAISE EXCEPTION 'M05 destination reconciliation failed';
  END IF;
  INSERT INTO public.m05_inventory_migration VALUES ('20261225_m05_inventory_public',v_source_schema,9,3,13,13,5,15,30);
END $migration$;
COMMIT;
