-- Owner review before and after each proposed change. Compare under a write freeze.
BEGIN READ ONLY;
SELECT current_database(), current_setting('neon.branch_id',true), current_user;
SELECT rolname,rolsuper,rolbypassrls,rolinherit,rolcanlogin FROM pg_roles
 WHERE rolname IN ('fitpod_shared_runtime','fitpod_m05_entries');
SELECT conrelid::regclass,conname,pg_get_constraintdef(oid) FROM pg_constraint
 WHERE conrelid IN ('public.raw_materials'::regclass,'public.recipe_items'::regclass,
 'public.inventory_material_map'::regclass,'public.inventory_movements'::regclass)
 ORDER BY 1,2;
SELECT table_name,column_name,data_type,numeric_precision,numeric_scale,is_nullable,
 has_column_privilege('fitpod_shared_runtime',format('public.%I',table_name),column_name,'SELECT') AS readable,
 has_column_privilege('fitpod_shared_runtime',format('public.%I',table_name),column_name,'INSERT') AS insertable,
 has_column_privilege('fitpod_shared_runtime',format('public.%I',table_name),column_name,'UPDATE') AS updatable
 FROM information_schema.columns WHERE table_schema='public'
 AND table_name IN ('inventory_material_categories','inventory_measurement_units','raw_materials',
 'inventory_material_map','inventory_movements','recipe_items','cafe_items','cafe_categories')
 ORDER BY table_name,ordinal_position;
SELECT count(*) AS missing_units FROM public.raw_materials m
 LEFT JOIN public.inventory_measurement_units u ON u.legacy_name=m.unit WHERE u.legacy_name IS NULL;
SELECT count(*) AS missing_maps FROM public.raw_materials m
 LEFT JOIN public.inventory_material_map x ON x.material_id=m.id WHERE x.material_id IS NULL;
SELECT count(*) AS duplicate_labels FROM (
 SELECT lower(legacy_name) FROM public.inventory_material_categories GROUP BY 1 HAVING count(*)>1
 UNION ALL SELECT lower(legacy_name) FROM public.inventory_measurement_units GROUP BY 1 HAVING count(*)>1
) duplicates;
SELECT p.code,p.is_active,p.is_operationally_assignable,count(rp.role_id) AS assignments
 FROM public.permissions p LEFT JOIN public.role_permissions rp ON rp.permission_id=p.id
 WHERE p.code IN ('operations.inventory_reports.read','operations.inventory_reports.export')
 GROUP BY 1,2,3;
SELECT oid::regprocedure,proowner::regrole,prosecdef,proacl,proconfig FROM pg_proc
 WHERE pronamespace='public'::regnamespace AND proname='inventory_save_recipe';
-- Only aggregate fingerprints leave the database.
SELECT 'raw_materials' AS relation,count(*),sum(hashtextextended(to_jsonb(t)::text,0)) AS fingerprint FROM public.raw_materials t;
SELECT 'inventory_material_map' AS relation,count(*),sum(hashtextextended(to_jsonb(t)::text,0)) AS fingerprint FROM public.inventory_material_map t;
SELECT 'inventory_material_categories' AS relation,count(*),sum(hashtextextended(to_jsonb(t)::text,0)) AS fingerprint FROM public.inventory_material_categories t;
SELECT 'inventory_measurement_units' AS relation,count(*),sum(hashtextextended(to_jsonb(t)::text,0)) AS fingerprint FROM public.inventory_measurement_units t;
SELECT 'inventory_movements' AS relation,count(*),sum(hashtextextended(to_jsonb(t)::text,0)) AS fingerprint FROM public.inventory_movements t;
SELECT 'recipe_items' AS relation,count(*),sum(hashtextextended(to_jsonb(t)::text,0)) AS fingerprint FROM public.recipe_items t;
SELECT 'cafe_items' AS relation,count(*),sum(hashtextextended(to_jsonb(t)::text,0)) AS fingerprint FROM public.cafe_items t;
SELECT 'cafe_categories' AS relation,count(*),sum(hashtextextended(to_jsonb(t)::text,0)) AS fingerprint FROM public.cafe_categories t;
ROLLBACK;
