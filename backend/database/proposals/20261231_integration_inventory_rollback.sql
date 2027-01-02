BEGIN;
SET LOCAL lock_timeout = '4s';
SET LOCAL statement_timeout = '30s';

DO $guard$
BEGIN
  IF NOT (
    (current_database() = 'postgres' AND current_user = 'fitpod_fixture'
      AND session_user = current_user AND inet_server_addr() = '127.0.0.1'::inet)
    OR (current_database() = 'fitpod_db' AND current_user = 'neondb_owner'
      AND session_user = current_user
      AND current_setting('neon.branch_id', true) IS NOT DISTINCT FROM 'br-green-sunset-ao1gag58'
      AND current_setting('fitpod.team_integration_approval', true) IS NOT DISTINCT FROM 'rollback-inventory')
  ) THEN
    RAISE EXCEPTION 'Wrong database, migration principal or approval';
  END IF;
END
$guard$;

REVOKE SELECT (source_supplier), INSERT (legacy_id, material_id, source_name, source_category,
  source_unit, source_unit_cost, source_supplier, source_schema),
  UPDATE (source_category, source_unit_cost, source_supplier) ON public.inventory_material_map FROM fitpod_shared_runtime;
REVOKE SELECT (legacy_name), INSERT (legacy_name, source_schema)
  ON public.inventory_material_categories, public.inventory_measurement_units FROM fitpod_shared_runtime;
REVOKE INSERT (id, name, unit, current_quantity, minimum_quantity, is_active),
  UPDATE (name, current_quantity, minimum_quantity, is_active) ON public.raw_materials FROM fitpod_shared_runtime;
REVOKE INSERT (legacy_id, material_id, kind, reference, occurred_at, quantity, detail, note, recorded_by,
  recorded_unit_cost, source_occurred_at, source_schema, source_table, source_timezone)
  ON public.inventory_movements FROM fitpod_shared_runtime;
DROP FUNCTION public.inventory_save_recipe(uuid,text,uuid[],numeric[]);
ALTER TABLE public.raw_materials DROP CONSTRAINT fitpod_inventory_unit_fk;
DROP INDEX public.fitpod_inventory_unit_ci;
DROP INDEX public.fitpod_inventory_category_ci;

COMMIT;
