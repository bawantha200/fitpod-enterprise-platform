-- Read-only M05 preflight. Execute with:
-- psql -v m05_target=production -v m05_source_schema=inventory -v m05_approval=... -f this-file.sql
\set ON_ERROR_STOP on
SELECT set_config('fitpod.m05_target', :'m05_target', false),
       set_config('fitpod.m05_source_schema', :'m05_source_schema', false),
       set_config('fitpod.m05_preflight_approval', :'m05_approval', false) AS configured;
SELECT current_database() AS database_name,
       current_setting('neon.branch_id', true) AS branch_name,
       current_setting('fitpod.m05_source_schema', true) AS source_schema,
       current_user AS runtime_role;

DO $$
DECLARE
  v_source_schema text := current_setting('fitpod.m05_source_schema', true);
  v_target text := current_setting('fitpod.m05_target', true);
BEGIN
  IF v_source_schema <> 'inventory' OR v_target NOT IN ('production','disposable')
     OR (v_target='production' AND (current_database() <> 'fitpod_db' OR current_user <> 'neondb_owner'
       OR current_setting('neon.branch_id', true) IS DISTINCT FROM 'br-green-sunset-ao1gag58'
       OR current_setting('fitpod.m05_preflight_approval', true) IS DISTINCT FROM 'fitpod_db:br-green-sunset-ao1gag58:m05-preflight'))
     OR (v_target='disposable' AND (current_database() <> 'postgres' OR current_user <> 'fitpod_fixture'
       OR nullif(current_setting('neon.branch_id', true),'') IS NOT NULL
       OR current_setting('fitpod.m05_preflight_approval', true) IS DISTINCT FROM 'disposable:m05-preflight')) THEN
    RAISE EXCEPTION 'M05 preflight target or source mismatch';
  END IF;
END $$;

DO $$
DECLARE v_source_schema text := current_setting('fitpod.m05_source_schema', true);
BEGIN
  IF (SELECT count(*) FROM information_schema.columns WHERE table_schema=v_source_schema AND table_name='material_categories') <> 1
     OR (SELECT count(*) FROM information_schema.columns WHERE table_schema=v_source_schema AND table_name='measurement_units') <> 1
     OR NOT EXISTS (SELECT FROM pg_constraint c JOIN pg_attribute a ON a.attrelid=c.conrelid AND a.attnum=ANY(c.conkey)
                    WHERE c.contype='p' AND c.conrelid=to_regclass(format('%I.material_categories',v_source_schema)) AND a.attname='name')
     OR NOT EXISTS (SELECT FROM pg_constraint c JOIN pg_attribute a ON a.attrelid=c.conrelid AND a.attnum=ANY(c.conkey)
                    WHERE c.contype='p' AND c.conrelid=to_regclass(format('%I.measurement_units',v_source_schema)) AND a.attname='name') THEN
    RAISE EXCEPTION 'M05 lookup tables must be name-only primary-key tables';
  END IF;
  IF EXISTS (SELECT FROM information_schema.columns WHERE table_schema=v_source_schema
       AND ((table_name='raw_materials' AND column_name='unit_cost')
         OR (table_name='stock' AND column_name IN ('quantity','minimum'))
         OR (table_name='recipe_items' AND column_name='quantity')
         OR (table_name='movements' AND column_name IN ('quantity','recorded_unit_cost')))
       AND (data_type <> 'numeric' OR numeric_precision IS NULL OR numeric_precision > 12 OR numeric_scale > 3)) THEN
    RAISE EXCEPTION 'M05 source numeric precision would require a lossy narrowing cast';
  END IF;
END $$;

SELECT format($sql$
  SELECT 'source_counts' AS check,
    (SELECT count(*) FROM %I.material_categories) AS material_categories,
    (SELECT count(*) FROM %I.measurement_units) AS measurement_units,
    (SELECT count(*) FROM %I.raw_materials) AS raw_materials,
    (SELECT count(*) FROM %I.stock) AS stock,
    (SELECT count(*) FROM %I.recipes) AS recipes,
    (SELECT count(*) FROM %I.recipe_items) AS recipe_items,
    (SELECT count(*) FROM %I.movements) AS movements
  $sql$, current_setting('fitpod.m05_source_schema', true), current_setting('fitpod.m05_source_schema', true), current_setting('fitpod.m05_source_schema', true),
  current_setting('fitpod.m05_source_schema', true), current_setting('fitpod.m05_source_schema', true), current_setting('fitpod.m05_source_schema', true), current_setting('fitpod.m05_source_schema', true)) AS generated_sql \gexec

SELECT table_name, column_name, data_type, udt_name, is_nullable
FROM information_schema.columns
WHERE table_schema=current_setting('fitpod.m05_source_schema', true)
  AND table_name IN ('material_categories','measurement_units','raw_materials','stock','recipes','recipe_items','movements')
ORDER BY table_name, ordinal_position;

SELECT conrelid::regclass AS source_table, conname, pg_get_constraintdef(oid) AS definition
FROM pg_constraint
WHERE connamespace=current_setting('fitpod.m05_source_schema', true)::regnamespace
  AND conrelid IN (SELECT c.oid FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
                   WHERE n.nspname=current_setting('fitpod.m05_source_schema', true)
                     AND c.relname IN ('material_categories','measurement_units','raw_materials','stock','recipes','recipe_items','movements'))
ORDER BY source_table, conname;

SELECT 'destination_contract' AS check,
  to_regclass('public.raw_materials') IS NOT NULL AS raw_materials_exists,
  to_regclass('public.recipe_items') IS NOT NULL AS recipe_items_exists,
  to_regclass('public.raw_material_purchases') IS NOT NULL AS purchases_exists,
  to_regclass('public.raw_material_waste') IS NOT NULL AS waste_exists,
  (SELECT count(*) FROM public.raw_materials) AS public_materials,
  (SELECT count(*) FROM public.recipe_items) AS public_recipe_items,
  (SELECT count(*) FROM public.raw_material_purchases) AS public_purchases,
  (SELECT count(*) FROM public.raw_material_waste) AS public_waste,
  (SELECT count(*) FROM public.cafe_items WHERE deleted_at IS NULL) AS active_cafe_items;

SELECT child_ns.nspname AS child_schema, child.relname AS child_table, c.conname AS constraint_name
FROM pg_constraint c
JOIN pg_class child ON child.oid=c.conrelid
JOIN pg_namespace child_ns ON child_ns.oid=child.relnamespace
WHERE c.contype='f' AND c.confrelid='public.raw_materials'::regclass
ORDER BY child_schema, child_table, constraint_name;
