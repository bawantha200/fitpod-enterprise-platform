BEGIN;
SET LOCAL lock_timeout='4s';
DO $guard$
BEGIN
  IF NOT ((current_database()='postgres' AND current_user='fitpod_fixture'
           AND inet_server_addr()='127.0.0.1'::inet)
       OR (current_database()='fitpod_db'
           AND coalesce(current_setting('neon.branch_id',true),'')='br-green-sunset-ao1gag58'
           AND current_setting('fitpod.m05_approval',true) IS NOT DISTINCT FROM 'rollback-runtime')) THEN
    RAISE EXCEPTION 'M05 target or approval mismatch';
  END IF;
END $guard$;
ALTER TABLE public.raw_materials ADD CONSTRAINT raw_materials_unit_check CHECK (unit IN ('g','ml','pcs'));
ALTER TABLE public.raw_materials DROP CONSTRAINT inventory_unit_fk;
DROP INDEX public.inventory_unit_ci;
DROP INDEX public.inventory_category_ci;
REVOKE fitpod_m05_entries FROM fitpod_shared_runtime;
REVOKE USAGE ON SCHEMA public FROM fitpod_m05_entries;
REVOKE SELECT(id,name,unit,current_quantity,minimum_quantity,is_active),
  INSERT(id,name,unit,current_quantity,minimum_quantity,is_active),
  UPDATE(name,current_quantity,minimum_quantity,is_active) ON public.raw_materials FROM fitpod_m05_entries;
REVOKE SELECT(legacy_id,material_id,source_category,source_unit_cost,source_supplier),
  INSERT(legacy_id,material_id,source_name,source_category,source_unit,source_unit_cost,source_supplier,source_schema),
  UPDATE(source_category,source_unit_cost,source_supplier) ON public.inventory_material_map FROM fitpod_m05_entries;
REVOKE SELECT(legacy_name),INSERT(legacy_name,source_schema)
  ON public.inventory_material_categories,public.inventory_measurement_units FROM fitpod_m05_entries;
REVOKE SELECT(id,material_id,kind,reference,occurred_at,quantity,detail,note,recorded_by,recorded_unit_cost),
  INSERT(legacy_id,material_id,kind,reference,occurred_at,quantity,detail,note,recorded_by,recorded_unit_cost,
    source_occurred_at,source_schema,source_table,source_timezone)
  ON public.inventory_movements FROM fitpod_m05_entries;
REVOKE SELECT(id,cafe_item_id,raw_material_id,quantity_required) ON public.recipe_items FROM fitpod_m05_entries;
REVOKE SELECT(id,name,category_id,category,description,selling_price,image_url,is_available,deleted_at,created_at,updated_at)
  ON public.cafe_items FROM fitpod_m05_entries;
REVOKE SELECT(id,name,is_active) ON public.cafe_categories FROM fitpod_m05_entries;
REVOKE EXECUTE ON FUNCTION public.inventory_save_recipe(uuid,text,uuid[],numeric[]) FROM fitpod_m05_entries;
DROP FUNCTION public.inventory_save_recipe(uuid,text,uuid[],numeric[]);
DROP ROLE fitpod_m05_entries;
COMMIT;
