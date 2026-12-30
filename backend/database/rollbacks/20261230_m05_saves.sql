BEGIN;
SET LOCAL lock_timeout='4s';
DO $guard$
BEGIN
  IF NOT ((current_database()='postgres' AND current_user='fitpod_fixture'
           AND inet_server_addr()='127.0.0.1'::inet)
       OR (current_database()='fitpod_db'
           AND coalesce(current_setting('neon.branch_id',true),'')='br-green-sunset-ao1gag58'
           AND current_setting('fitpod.m05_approval',true) IS NOT DISTINCT FROM 'rollback-saves')) THEN
    RAISE EXCEPTION 'M05 target or approval mismatch';
  END IF;
END $guard$;
REVOKE fitpod_m05_saves FROM fitpod_shared_runtime;
REVOKE SELECT(legacy_name) ON public.inventory_material_categories,public.inventory_measurement_units FROM fitpod_m05_saves;
REVOKE SELECT(source_supplier) ON public.inventory_material_map FROM fitpod_m05_saves;
REVOKE UPDATE(current_quantity) ON public.raw_materials FROM fitpod_m05_saves;
REVOKE INSERT(legacy_id,material_id,kind,reference,occurred_at,quantity,detail,note,recorded_by,recorded_unit_cost,
  source_occurred_at,source_schema,source_table,source_timezone) ON public.inventory_movements FROM fitpod_m05_saves;
REVOKE EXECUTE ON FUNCTION public.inventory_save_recipe(uuid,text,uuid[],numeric[]) FROM fitpod_m05_saves;
DROP FUNCTION public.inventory_save_recipe(uuid,text,uuid[],numeric[]);
DROP ROLE fitpod_m05_saves;
COMMIT;
