-- Prepared forward migration: make the public Cafe tables canonical for M05.
-- This does not rewrite or delete the executed M05 source migration.
-- Execute only after candidate and zero-price approvals:
-- psql -v m05_target=production -v m05_source_schema=inventory `
--   -v m05_approval='fitpod_db:br-green-sunset-ao1gag58:m05-inventory-canonicalize' `
--   -v m05_candidate_approval='fitpod_db:br-green-sunset-ao1gag58:m05-cafe-candidate' `
--   -v m05_zero_price_approval='fitpod_db:br-green-sunset-ao1gag58:m05-zero-price' `
--   -f this-file.sql
\set ON_ERROR_STOP on
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';
SELECT pg_advisory_xact_lock(46190, 6);
SELECT set_config('fitpod.m05_target', :'m05_target', true),
       set_config('fitpod.m05_source_schema', :'m05_source_schema', true),
       set_config('fitpod.m05_canonical_approval', :'m05_approval', true),
       set_config('fitpod.m05_candidate_approval', :'m05_candidate_approval', true),
       set_config('fitpod.m05_zero_price_approval', :'m05_zero_price_approval', true);

DO $$
DECLARE v_target text := current_setting('fitpod.m05_target', true);
BEGIN
  IF v_target NOT IN ('production','disposable')
     OR current_setting('fitpod.m05_source_schema', true) <> 'inventory'
     OR (v_target='production' AND (current_database() <> 'fitpod_db' OR current_user <> 'neondb_owner'
       OR current_setting('neon.branch_id', true) IS DISTINCT FROM 'br-green-sunset-ao1gag58'
       OR pg_is_in_recovery()
       OR current_setting('fitpod.m05_canonical_approval', true) IS DISTINCT FROM 'fitpod_db:br-green-sunset-ao1gag58:m05-inventory-canonicalize'
       OR current_setting('fitpod.m05_candidate_approval', true) IS DISTINCT FROM 'fitpod_db:br-green-sunset-ao1gag58:m05-cafe-candidate'
       OR current_setting('fitpod.m05_zero_price_approval', true) IS DISTINCT FROM 'fitpod_db:br-green-sunset-ao1gag58:m05-zero-price'))
     OR (v_target='disposable' AND (current_database() <> 'postgres' OR current_user <> 'fitpod_fixture'
       OR nullif(current_setting('neon.branch_id', true),'') IS NOT NULL
       OR current_setting('fitpod.m05_canonical_approval', true) IS DISTINCT FROM 'disposable:m05-inventory-canonicalize'
       OR current_setting('fitpod.m05_candidate_approval', true) IS DISTINCT FROM 'disposable:m05-cafe-candidate'
       OR current_setting('fitpod.m05_zero_price_approval', true) IS DISTINCT FROM 'disposable:m05-zero-price')) THEN
    RAISE EXCEPTION 'M05 canonicalization target or approval mismatch';
  END IF;
  IF EXISTS (SELECT FROM information_schema.tables WHERE table_schema='public' AND table_name IN
      ('inventory_material_categories','inventory_measurement_units','inventory_material_map','inventory_recipes',
       'inventory_movements','inventory_recipe_cafe_candidates','inventory_recipe_items_backup','inventory_migration')) THEN
    RAISE EXCEPTION 'Canonical Inventory tables already exist; this forward migration is not idempotent';
  END IF;
  IF NOT EXISTS (SELECT FROM information_schema.tables WHERE table_schema='public' AND table_name='m05_inventory_material_map')
     OR NOT EXISTS (SELECT FROM information_schema.tables WHERE table_schema='public' AND table_name='m05_inventory_recipes')
     OR NOT EXISTS (SELECT FROM information_schema.tables WHERE table_schema='public' AND table_name='m05_inventory_recipe_items')
     OR NOT EXISTS (SELECT FROM information_schema.tables WHERE table_schema='public' AND table_name='m05_inventory_recipe_cafe_candidates') THEN
    RAISE EXCEPTION 'Executed M05 projection is incomplete';
  END IF;
  IF (SELECT count(*) FROM public.m05_inventory_recipe_cafe_candidates WHERE match_type='unmatched') <> 4
     OR (SELECT count(*) FROM public.m05_inventory_recipe_cafe_candidates WHERE cafe_item_id IS NOT NULL) <> 1
     OR EXISTS (SELECT FROM public.m05_inventory_recipe_cafe_candidates WHERE approved) THEN
    RAISE EXCEPTION 'Cafe candidate evidence is not the reviewed four-plus-one contract';
  END IF;
  IF current_setting('fitpod.m05_candidate_approval', true) = ''
     OR current_setting('fitpod.m05_zero_price_approval', true) = '' THEN
    RAISE EXCEPTION 'Explicit candidate and zero-price approvals are required';
  END IF;
  IF (SELECT count(*) FROM information_schema.columns WHERE table_schema='public' AND table_name='cafe_items'
      AND column_name IN ('id','category_id','category','name','description','selling_price','image_url','is_available','deleted_at')) <> 9
     OR (SELECT data_type FROM information_schema.columns WHERE table_schema='public' AND table_name='cafe_items' AND column_name='selling_price') <> 'numeric' THEN
    RAISE EXCEPTION 'Cafe item contract does not support guarded zero-price creation';
  END IF;
END $$;

CREATE TEMP TABLE m05_canonical_recipe_map (
  legacy_recipe_id text PRIMARY KEY, cafe_item_id uuid NOT NULL, recipe_name text NOT NULL
) ON COMMIT DROP;

INSERT INTO m05_canonical_recipe_map
SELECT r.legacy_id, c.cafe_item_id, r.name
FROM public.m05_inventory_recipes r
JOIN public.m05_inventory_recipe_cafe_candidates c ON c.recipe_id=r.id
WHERE c.cafe_item_id IS NOT NULL;

DO $$
DECLARE r record; v_category_id uuid; v_category text; v_new_id uuid;
BEGIN
  SELECT i.category_id, i.category INTO v_category_id, v_category
  FROM public.cafe_items i
  JOIN m05_canonical_recipe_map x ON x.cafe_item_id=i.id
  LIMIT 1;
  IF v_category_id IS NULL OR v_category IS NULL THEN
    RAISE EXCEPTION 'The approved Cafe candidate has no reusable category';
  END IF;
  FOR r IN SELECT legacy_id, name FROM public.m05_inventory_recipes
           WHERE legacy_id NOT IN (SELECT legacy_recipe_id FROM m05_canonical_recipe_map)
           ORDER BY legacy_id LOOP
    IF EXISTS (SELECT FROM public.cafe_items WHERE deleted_at IS NULL AND lower(trim(name))=lower(trim(r.name))) THEN
      RAISE EXCEPTION 'Unmatched recipe name already exists in Cafe items: %', r.name;
    END IF;
    INSERT INTO public.cafe_items(category_id, category, name, description, selling_price, image_url, is_available)
      VALUES (v_category_id, v_category, r.name, 'Imported from Inventory recipe', 0, NULL, false)
      RETURNING id INTO v_new_id;
    INSERT INTO m05_canonical_recipe_map VALUES (r.legacy_id, v_new_id, r.name);
  END LOOP;
END $$;

DO $$
BEGIN
  IF EXISTS (SELECT FROM public.m05_inventory_recipe_items i
    JOIN public.m05_inventory_recipes r ON r.id=i.recipe_id
    JOIN m05_canonical_recipe_map x ON x.legacy_recipe_id=r.legacy_id
    JOIN public.m05_inventory_material_map m ON m.legacy_id=i.legacy_material_id
    JOIN public.recipe_items p ON p.cafe_item_id=x.cafe_item_id AND p.raw_material_id=m.material_id
    WHERE p.quantity_required IS DISTINCT FROM i.quantity) THEN
    RAISE EXCEPTION 'Existing canonical recipe relationship conflicts with M05 evidence';
  END IF;
END $$;

INSERT INTO public.recipe_items(id, cafe_item_id, raw_material_id, quantity_required)
SELECT gen_random_uuid(), x.cafe_item_id, m.material_id, i.quantity
FROM public.m05_inventory_recipe_items i
JOIN public.m05_inventory_recipes r ON r.id=i.recipe_id
JOIN m05_canonical_recipe_map x ON x.legacy_recipe_id=r.legacy_id
JOIN public.m05_inventory_material_map m ON m.legacy_id=i.legacy_material_id
WHERE NOT EXISTS (SELECT FROM public.recipe_items p
                  WHERE p.cafe_item_id=x.cafe_item_id AND p.raw_material_id=m.material_id);

DO $$
BEGIN
  IF (SELECT count(*) FROM m05_canonical_recipe_map) <> 5
     OR (SELECT count(*) FROM public.recipe_items p JOIN m05_canonical_recipe_map x ON x.cafe_item_id=p.cafe_item_id) < 15 THEN
    RAISE EXCEPTION 'Canonical Cafe recipe integration did not produce all five recipes and fifteen ingredients';
  END IF;
  UPDATE public.m05_inventory_recipe_cafe_candidates
  SET approved=true
  WHERE cafe_item_id IS NOT NULL;
END $$;

ALTER TABLE public.m05_inventory_material_categories RENAME TO inventory_material_categories;
ALTER TABLE public.m05_inventory_measurement_units RENAME TO inventory_measurement_units;
ALTER TABLE public.m05_inventory_material_map RENAME TO inventory_material_map;
ALTER TABLE public.m05_inventory_recipes RENAME TO inventory_recipes;
ALTER TABLE public.m05_inventory_movements RENAME TO inventory_movements;
ALTER TABLE public.m05_inventory_recipe_cafe_candidates RENAME TO inventory_recipe_cafe_candidates;
ALTER TABLE public.m05_inventory_recipe_items RENAME TO inventory_recipe_items_backup;
ALTER TABLE public.m05_inventory_migration RENAME TO inventory_migration;

COMMENT ON TABLE public.inventory_recipe_items_backup IS 'Retained M05 backup; public.recipe_items is canonical after 20261225';
COMMIT;
