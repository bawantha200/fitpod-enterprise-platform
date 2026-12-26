-- Guarded M05 rollback. Prefer a reviewed forward repair after live writes.
-- Execute with psql -v m05_target=production -v m05_source_schema=inventory -v m05_approval=... .
\set ON_ERROR_STOP on
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';
SELECT pg_advisory_xact_lock(46190, 5);
SELECT set_config('fitpod.m05_target', :'m05_target', true),
       set_config('fitpod.m05_source_schema', :'m05_source_schema', true),
       set_config('fitpod.m05_rollback_approval', :'m05_approval', true);
DO $$
DECLARE
  expected record;
  fk record;
  has_rows boolean;
  object_name text;
  v_source_schema text := current_setting('fitpod.m05_source_schema');
BEGIN
  IF current_setting('fitpod.m05_target', true) NOT IN ('production','disposable')
     OR v_source_schema <> 'inventory'
     OR (current_setting('fitpod.m05_target', true)='production' AND
       (current_database() <> 'fitpod_db' OR current_user <> 'neondb_owner' OR current_setting('neon.branch_id', true) IS DISTINCT FROM 'br-green-sunset-ao1gag58'
        OR current_setting('fitpod.m05_rollback_approval', true) IS DISTINCT FROM 'fitpod_db:br-green-sunset-ao1gag58:m05-public-rollback'))
     OR (current_setting('fitpod.m05_target', true)='disposable' AND
       (current_database() <> 'postgres' OR current_user <> 'fitpod_fixture'
        OR nullif(current_setting('neon.branch_id', true),'') IS NOT NULL
        OR current_setting('fitpod.m05_rollback_approval', true) IS DISTINCT FROM 'disposable:m05-public-rollback')) THEN
    RAISE EXCEPTION 'M05 rollback target, approval or source schema mismatch';
  END IF;
  SELECT * INTO expected FROM public.m05_inventory_migration WHERE migration_id='20261225_m05_inventory_public' FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'M05 migration marker is missing'; END IF;
  FOREACH object_name IN ARRAY ARRAY['m05_inventory_material_categories','m05_inventory_measurement_units',
      'm05_inventory_material_map','m05_inventory_recipes','m05_inventory_recipe_items',
      'm05_inventory_movements','m05_inventory_recipe_cafe_candidates','m05_inventory_migration'] LOOP
    IF to_regclass('public.' || object_name) IS NULL
       OR obj_description(to_regclass('public.' || object_name),'pg_class') IS DISTINCT FROM 'FitPod M05 public projection 20261225' THEN
      RAISE EXCEPTION 'M05 projection object ownership marker changed';
    END IF;
  END LOOP;
  IF EXISTS (SELECT FROM public.m05_inventory_recipe_cafe_candidates WHERE approved) THEN
    RAISE EXCEPTION 'Approved Cafe mappings require a reviewed forward repair';
  END IF;
  CREATE TEMP TABLE m05_rollback_source_categories AS SELECT name::text AS name FROM inventory.material_categories;
  CREATE TEMP TABLE m05_rollback_source_units AS SELECT name::text AS name FROM inventory.measurement_units;
  CREATE TEMP TABLE m05_rollback_source_materials AS SELECT id::text AS id,name::text AS name,category::text AS category,unit::text AS unit,unit_cost::numeric AS unit_cost,supplier::text AS supplier,active::boolean AS active,created_at::timestamptz AS created_at FROM inventory.raw_materials;
  CREATE TEMP TABLE m05_rollback_source_stock AS SELECT material_id::text AS id,quantity::numeric AS quantity,minimum::numeric AS minimum FROM inventory.stock;
  CREATE TEMP TABLE m05_rollback_source_recipe_items AS SELECT recipe_id::text AS recipe_id,material_id::text AS material_id,quantity::numeric AS quantity FROM inventory.recipe_items;
  CREATE TEMP TABLE m05_rollback_source_movements AS SELECT id::text AS id,material_id::text AS material_id,kind::text AS kind,reference::text AS reference,occurred_at::text AS occurred_at,quantity::numeric AS quantity,detail::text AS detail,note::text AS note,recorded_by::text AS recorded_by,recorded_unit_cost::numeric AS recorded_unit_cost FROM inventory.movements;
  IF EXISTS (SELECT FROM m05_rollback_source_categories s FULL OUTER JOIN public.m05_inventory_material_categories d ON d.legacy_name=s.name WHERE s.name IS NULL OR d.legacy_name IS NULL OR d.source_schema IS DISTINCT FROM v_source_schema)
     OR EXISTS (SELECT FROM m05_rollback_source_units s FULL OUTER JOIN public.m05_inventory_measurement_units d ON d.legacy_name=s.name WHERE s.name IS NULL OR d.legacy_name IS NULL OR d.source_schema IS DISTINCT FROM v_source_schema)
     OR EXISTS (SELECT FROM m05_rollback_source_materials s FULL OUTER JOIN public.m05_inventory_material_map x ON x.legacy_id=s.id LEFT JOIN public.raw_materials p ON p.id=x.material_id WHERE s.id IS NULL OR x.legacy_id IS NULL OR p.id IS NULL OR x.source_schema IS DISTINCT FROM v_source_schema OR x.source_name IS DISTINCT FROM s.name OR x.source_category IS DISTINCT FROM s.category OR x.source_unit IS DISTINCT FROM s.unit OR x.source_unit_cost IS DISTINCT FROM s.unit_cost OR x.source_supplier IS DISTINCT FROM s.supplier OR x.source_created_at IS DISTINCT FROM s.created_at OR p.name IS DISTINCT FROM s.name OR p.unit IS DISTINCT FROM s.unit OR p.is_active IS DISTINCT FROM s.active)
     OR EXISTS (SELECT FROM m05_rollback_source_stock s FULL OUTER JOIN public.m05_inventory_material_map x ON x.legacy_id=s.id LEFT JOIN public.raw_materials p ON p.id=x.material_id WHERE s.id IS NULL OR x.legacy_id IS NULL OR p.id IS NULL OR p.current_quantity IS DISTINCT FROM s.quantity::numeric(12,3) OR p.minimum_quantity IS DISTINCT FROM s.minimum::numeric(12,3))
     OR EXISTS (SELECT FROM m05_rollback_source_recipe_items s FULL OUTER JOIN (SELECT d.*,r.legacy_id AS recipe_legacy FROM public.m05_inventory_recipe_items d LEFT JOIN public.m05_inventory_recipes r ON r.id=d.recipe_id) d ON d.recipe_legacy=s.recipe_id AND d.legacy_material_id=s.material_id WHERE s.recipe_id IS NULL OR d.recipe_legacy IS NULL OR d.material_id IS NULL OR d.quantity IS DISTINCT FROM s.quantity::numeric(12,3))
     OR EXISTS (SELECT FROM m05_rollback_source_movements s FULL OUTER JOIN public.m05_inventory_movements d ON d.legacy_id=s.id LEFT JOIN public.m05_inventory_material_map x ON x.legacy_id=s.material_id WHERE s.id IS NULL OR d.legacy_id IS NULL OR x.material_id IS NULL OR d.material_id IS DISTINCT FROM x.material_id OR d.kind IS DISTINCT FROM s.kind OR d.reference IS DISTINCT FROM s.reference OR d.occurred_at IS DISTINCT FROM s.occurred_at OR d.quantity IS DISTINCT FROM s.quantity::numeric(12,3) OR d.detail IS DISTINCT FROM s.detail OR d.note IS DISTINCT FROM s.note OR d.recorded_by IS DISTINCT FROM s.recorded_by OR d.recorded_unit_cost IS DISTINCT FROM s.recorded_unit_cost::numeric(12,3)) THEN
    RAISE EXCEPTION 'M05 values changed; use a reviewed forward repair instead of rollback';
  END IF;
  -- Constraints are only a candidate list. Inspect actual rows for every
  -- single-column FK into raw_materials before deleting migrated UUIDs.
  FOR fk IN SELECT c.conrelid, n.nspname AS child_schema, cl.relname AS child_table,
                   a.attname AS child_column
            FROM pg_constraint c JOIN pg_class cl ON cl.oid=c.conrelid
            JOIN pg_namespace n ON n.oid=cl.relnamespace
            JOIN pg_attribute a ON a.attrelid=c.conrelid AND a.attnum=c.conkey[1]
            WHERE c.contype='f' AND c.confrelid='public.raw_materials'::regclass
              AND cardinality(c.conkey)=1 AND cl.relname NOT IN ('m05_inventory_material_map','m05_inventory_recipe_items','m05_inventory_movements') LOOP
    EXECUTE format('SELECT EXISTS (SELECT FROM %I.%I child JOIN public.m05_inventory_material_map m ON child.%I=m.material_id)', fk.child_schema, fk.child_table, fk.child_column) INTO has_rows;
    IF has_rows THEN RAISE EXCEPTION 'M05 material has downstream rows in %.%', fk.child_schema, fk.child_table; END IF;
  END LOOP;
  IF EXISTS (SELECT FROM pg_constraint c WHERE c.contype='f' AND c.confrelid='public.raw_materials'::regclass AND cardinality(c.conkey)<>1) THEN
    RAISE EXCEPTION 'Composite downstream material references require manual rollback review';
  END IF;
END $$;
-- Preserve the migrated UUIDs before removing the projection map.  The map
-- owns a foreign key into public.raw_materials, so it must be removed before
-- the corresponding public rows can be deleted.
CREATE TEMP TABLE m05_rollback_material_ids ON COMMIT DROP AS
  SELECT material_id FROM public.m05_inventory_material_map;
DROP TABLE public.m05_inventory_recipe_cafe_candidates;
DROP TABLE public.m05_inventory_recipe_items;
DROP TABLE public.m05_inventory_movements;
DROP TABLE public.m05_inventory_recipes;
DROP TABLE public.m05_inventory_material_categories;
DROP TABLE public.m05_inventory_measurement_units;
DROP TABLE public.m05_inventory_material_map;
DELETE FROM public.raw_materials p
 USING m05_rollback_material_ids m
 WHERE p.id=m.material_id;
DROP TABLE public.m05_inventory_migration;
COMMIT;
