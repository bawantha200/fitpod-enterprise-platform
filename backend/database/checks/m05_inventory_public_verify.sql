-- Read-only aggregate verification. Execute with:
-- psql -v m05_target=production -v m05_source_schema=inventory -v m05_approval=... -f this-file.sql
\set ON_ERROR_STOP on
SELECT set_config('fitpod.m05_target', :'m05_target', false),
       set_config('fitpod.m05_source_schema', :'m05_source_schema', false),
       set_config('fitpod.m05_verify_approval', :'m05_approval', false) AS configured;
DO $$
DECLARE v_target text := current_setting('fitpod.m05_target', true);
BEGIN
  IF v_target NOT IN ('production','disposable')
     OR (v_target='production' AND (current_database() <> 'fitpod_db' OR current_user <> 'neondb_owner'
       OR current_setting('neon.branch_id', true) IS DISTINCT FROM 'br-green-sunset-ao1gag58'
       OR current_setting('fitpod.m05_verify_approval', true) IS DISTINCT FROM 'fitpod_db:br-green-sunset-ao1gag58:m05-verify'))
     OR (v_target='disposable' AND (current_database() <> 'postgres' OR current_user <> 'fitpod_fixture'
       OR nullif(current_setting('neon.branch_id', true),'') IS NOT NULL
       OR current_setting('fitpod.m05_verify_approval', true) IS DISTINCT FROM 'disposable:m05-verify')) THEN
    RAISE EXCEPTION 'M05 verification target or approval mismatch';
  END IF;
END $$;

SELECT format($sql$
CREATE TEMP TABLE m05_verification_result AS
WITH
sc AS (SELECT count(*) AS n FROM %I.material_categories),
su AS (SELECT count(*) AS n FROM %I.measurement_units),
sm AS (SELECT * FROM %I.raw_materials),
ss AS (SELECT * FROM %I.stock),
sr AS (SELECT * FROM %I.recipes),
sri AS (SELECT * FROM %I.recipe_items),
sv AS (SELECT * FROM %I.movements),
category_check AS (
  SELECT count(*) FILTER (WHERE s.name IS NULL OR d.legacy_name IS NULL OR d.source_schema IS DISTINCT FROM current_setting('fitpod.m05_source_schema', true)) AS mismatches
  FROM %I.material_categories s FULL OUTER JOIN public.m05_inventory_material_categories d ON d.legacy_name=s.name
),
unit_check AS (
  SELECT count(*) FILTER (WHERE s.name IS NULL OR d.legacy_name IS NULL OR d.source_schema IS DISTINCT FROM current_setting('fitpod.m05_source_schema', true)) AS mismatches
  FROM %I.measurement_units s FULL OUTER JOIN public.m05_inventory_measurement_units d ON d.legacy_name=s.name
),
material_check AS (
  SELECT count(*) FILTER (WHERE s.id IS NULL OR d.legacy_id IS NULL OR p.id IS NULL OR d.source_schema IS DISTINCT FROM current_setting('fitpod.m05_source_schema', true)
       OR d.source_name IS DISTINCT FROM s.name OR d.source_category IS DISTINCT FROM s.category OR d.source_unit IS DISTINCT FROM s.unit
       OR d.source_unit_cost IS DISTINCT FROM s.unit_cost OR d.source_supplier IS DISTINCT FROM s.supplier OR d.source_created_at IS DISTINCT FROM s.created_at
       OR p.name IS DISTINCT FROM s.name OR p.unit IS DISTINCT FROM s.unit OR p.is_active IS DISTINCT FROM s.active) AS mismatches
  FROM %I.raw_materials s FULL OUTER JOIN public.m05_inventory_material_map d ON d.legacy_id=s.id
  LEFT JOIN public.raw_materials p ON p.id=d.material_id
),
stock_check AS (
  SELECT count(*) FILTER (WHERE s.material_id IS NULL OR d.legacy_id IS NULL OR p.id IS NULL
       OR p.current_quantity IS DISTINCT FROM s.quantity::numeric(12,3) OR p.minimum_quantity IS DISTINCT FROM s.minimum::numeric(12,3)) AS mismatches
  FROM %I.stock s FULL OUTER JOIN public.m05_inventory_material_map d ON d.legacy_id=s.material_id
  LEFT JOIN public.raw_materials p ON p.id=d.material_id
),
recipe_check AS (
  SELECT count(*) FILTER (WHERE s.id IS NULL OR d.legacy_id IS NULL OR d.source_schema IS DISTINCT FROM current_setting('fitpod.m05_source_schema', true)
       OR d.name IS DISTINCT FROM s.name OR d.category IS DISTINCT FROM s.category) AS mismatches
  FROM %I.recipes s FULL OUTER JOIN public.m05_inventory_recipes d ON d.legacy_id=s.id
),
recipe_item_check AS (
  SELECT count(*) FILTER (WHERE s.recipe_id IS NULL OR d.recipe_legacy IS NULL OR d.material_id IS NULL
       OR d.quantity IS DISTINCT FROM s.quantity::numeric(12,3)) AS mismatches
  FROM (SELECT d.*, r.legacy_id AS recipe_legacy FROM public.m05_inventory_recipe_items d
        LEFT JOIN public.m05_inventory_recipes r ON r.id=d.recipe_id) d
  FULL OUTER JOIN %I.recipe_items s ON s.recipe_id=d.recipe_legacy AND s.material_id=d.legacy_material_id
),
movement_check AS (
  SELECT count(*) FILTER (WHERE s.id IS NULL OR d.legacy_id IS NULL OR x.material_id IS NULL OR d.material_id IS DISTINCT FROM x.material_id
       OR d.kind IS DISTINCT FROM s.kind OR d.reference IS DISTINCT FROM s.reference OR d.occurred_at IS DISTINCT FROM s.occurred_at::text
       OR d.quantity IS DISTINCT FROM s.quantity::numeric(12,3) OR d.detail IS DISTINCT FROM s.detail OR d.note IS DISTINCT FROM s.note
       OR d.recorded_by IS DISTINCT FROM s.recorded_by OR d.recorded_unit_cost IS DISTINCT FROM s.recorded_unit_cost::numeric(12,3)) AS mismatches
  FROM %I.movements s FULL OUTER JOIN public.m05_inventory_movements d ON d.legacy_id=s.id::text
  LEFT JOIN public.m05_inventory_material_map x ON x.legacy_id=s.material_id::text
),
stock_orphans AS (
  SELECT count(*) AS n FROM public.raw_materials p LEFT JOIN public.m05_inventory_material_map d ON d.material_id=p.id
  WHERE d.material_id IS NULL
)
SELECT 'm05_public_verification' AS check,
  (SELECT n FROM sc) AS source_material_categories,
  (SELECT n FROM su) AS source_measurement_units,
  (SELECT count(*) FROM sm) AS source_materials,
  (SELECT count(*) FROM ss) AS source_stock,
  (SELECT count(*) FROM sr) AS source_recipes,
  (SELECT count(*) FROM sri) AS source_recipe_items,
  (SELECT count(*) FROM sv) AS source_movements,
  (SELECT count(*) FROM public.m05_inventory_material_categories) AS destination_material_categories,
  (SELECT count(*) FROM public.m05_inventory_measurement_units) AS destination_measurement_units,
  (SELECT count(*) FROM public.m05_inventory_material_map) AS mapped_materials,
  (SELECT count(*) FROM public.m05_inventory_recipes) AS destination_recipes,
  (SELECT count(*) FROM public.m05_inventory_recipe_items) AS destination_recipe_items,
  (SELECT count(*) FROM public.m05_inventory_movements) AS destination_movements,
  (SELECT mismatches FROM category_check) AS category_mismatches,
  (SELECT mismatches FROM unit_check) AS unit_mismatches,
  (SELECT mismatches FROM material_check) AS material_metadata_mismatches,
  (SELECT mismatches FROM stock_check) AS stock_mismatches,
  (SELECT mismatches FROM recipe_check) AS recipe_mismatches,
  (SELECT mismatches FROM recipe_item_check) AS recipe_item_mismatches,
  (SELECT mismatches FROM movement_check) AS movement_history_mismatches,
  (SELECT n FROM stock_orphans) AS orphan_public_materials,
  (SELECT count(*) FROM public.m05_inventory_recipe_cafe_candidates WHERE NOT approved) AS pending_cafe_mappings,
  (SELECT count(*) FROM public.m05_inventory_recipe_cafe_candidates WHERE approved) AS approved_cafe_mappings,
  (SELECT count(*) FROM public.m05_inventory_material_map WHERE source_created_at IS NULL) AS null_source_timestamps
$sql$, current_setting('fitpod.m05_source_schema', true), current_setting('fitpod.m05_source_schema', true),
  current_setting('fitpod.m05_source_schema', true), current_setting('fitpod.m05_source_schema', true),
  current_setting('fitpod.m05_source_schema', true), current_setting('fitpod.m05_source_schema', true),
  current_setting('fitpod.m05_source_schema', true), current_setting('fitpod.m05_source_schema', true),
  current_setting('fitpod.m05_source_schema', true), current_setting('fitpod.m05_source_schema', true),
  current_setting('fitpod.m05_source_schema', true), current_setting('fitpod.m05_source_schema', true),
  current_setting('fitpod.m05_source_schema', true), current_setting('fitpod.m05_source_schema', true)) AS generated_sql \gexec

SELECT * FROM m05_verification_result;
DO $$
DECLARE failures bigint;
BEGIN
  SELECT category_mismatches + unit_mismatches + material_metadata_mismatches + stock_mismatches
       + recipe_mismatches + recipe_item_mismatches + movement_history_mismatches + orphan_public_materials
       + approved_cafe_mappings
       + CASE WHEN pending_cafe_mappings <> 5 THEN 1 ELSE 0 END
    INTO failures FROM m05_verification_result;
  IF failures > 0 THEN RAISE EXCEPTION 'M05 verification found % mismatches', failures; END IF;
END $$;
