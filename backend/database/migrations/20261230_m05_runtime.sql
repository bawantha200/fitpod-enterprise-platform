BEGIN;
SET LOCAL lock_timeout='4s';
DO $guard$
BEGIN
  IF NOT ((current_database()='postgres' AND current_user='fitpod_fixture'
           AND inet_server_addr()='127.0.0.1'::inet)
       OR (current_database()='fitpod_db'
           AND coalesce(current_setting('neon.branch_id',true),'')='br-green-sunset-ao1gag58'
           AND current_setting('fitpod.m05_approval',true) IS NOT DISTINCT FROM 'apply-runtime')) THEN
    RAISE EXCEPTION 'M05 target or approval mismatch';
  END IF;
END $guard$;
-- Abort on schema drift. Replace only the known three-unit check.
DO $$
BEGIN
  IF EXISTS (SELECT FROM pg_roles WHERE rolname='fitpod_shared_runtime'
    AND (rolsuper OR rolbypassrls OR NOT rolinherit)) THEN
    RAISE EXCEPTION 'Unexpected runtime role';
  END IF;
  IF NOT EXISTS (SELECT FROM pg_constraint WHERE conrelid='public.raw_materials'::regclass
    AND conname='raw_materials_unit_check'
    AND pg_get_constraintdef(oid) = 'CHECK ((unit = ANY (ARRAY[''g''::text, ''ml''::text, ''pcs''::text])))') THEN
    RAISE EXCEPTION 'Review raw_materials unit constraint before applying';
  END IF;
END $$;
ALTER TABLE public.raw_materials ADD CONSTRAINT inventory_unit_fk FOREIGN KEY(unit)
  REFERENCES public.inventory_measurement_units(legacy_name);
ALTER TABLE public.raw_materials DROP CONSTRAINT raw_materials_unit_check;
CREATE UNIQUE INDEX inventory_category_ci ON public.inventory_material_categories(lower(legacy_name));
CREATE UNIQUE INDEX inventory_unit_ci ON public.inventory_measurement_units(lower(legacy_name));

-- Serialize with Cafe checkout via its menu item lock. Never rename, reprice or
-- publish a menu item. Only attach to an unambiguous existing item without lines.
CREATE FUNCTION public.inventory_save_recipe(item uuid, title text, ids uuid[], amounts numeric[])
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE
  target uuid;
  creating boolean := item IS NULL;
BEGIN
  IF title IS NULL OR length(trim(title)) NOT BETWEEN 1 AND 150
     OR coalesce(cardinality(ids),0) NOT BETWEEN 1 AND 50
     OR cardinality(ids) IS DISTINCT FROM cardinality(amounts)
     OR (SELECT count(DISTINCT id) FROM unnest(ids) AS x(id)) <> cardinality(ids)
     OR EXISTS (SELECT FROM unnest(amounts) AS x(q) WHERE q IS NULL OR q<=0 OR q>999999999.999 OR q<>round(q,3))
    THEN RETURN NULL; END IF;
  IF creating THEN
    PERFORM pg_advisory_xact_lock(46193,hashtext(lower(trim(title))));
    target := (SELECT id FROM public.cafe_items WHERE lower(trim(name))=lower(trim(title)) AND deleted_at IS NULL);
    IF target IS NULL THEN
      INSERT INTO public.cafe_items(category_id,category,name,description,selling_price,is_available)
        SELECT c.id,c.name,trim(title),'Inventory recipe',0,false
        FROM public.cafe_categories c WHERE c.is_active AND EXISTS
          (SELECT FROM public.cafe_items i JOIN public.recipe_items p ON p.cafe_item_id=i.id
           WHERE i.category_id=c.id AND i.deleted_at IS NULL)
        ORDER BY c.id LIMIT 1 RETURNING id INTO target;
    END IF;
  ELSE
    target := item;
  END IF;
  IF target IS NULL THEN RETURN NULL; END IF;
  PERFORM pg_advisory_xact_lock(46191,hashtext(target::text));
  PERFORM 1 FROM public.cafe_items i JOIN public.cafe_categories c ON c.id=i.category_id
    WHERE i.id=target AND lower(trim(i.name))=lower(trim(title)) AND i.deleted_at IS NULL AND c.is_active
    FOR UPDATE OF i;
  IF NOT FOUND OR creating = EXISTS(SELECT FROM public.recipe_items WHERE cafe_item_id=target)
    THEN RAISE EXCEPTION 'Recipe conflict' USING ERRCODE='23514'; END IF;
  PERFORM 1 FROM public.raw_materials WHERE id=ANY(ids) AND is_active ORDER BY id FOR SHARE;
  IF (SELECT count(*) FROM public.raw_materials WHERE id=ANY(ids) AND is_active) <> cardinality(ids)
    THEN RAISE EXCEPTION 'Invalid ingredients' USING ERRCODE='23514'; END IF;
  DELETE FROM public.recipe_items WHERE cafe_item_id=target AND NOT (raw_material_id=ANY(ids));
  INSERT INTO public.recipe_items(id,cafe_item_id,raw_material_id,quantity_required)
    SELECT gen_random_uuid(),target,x.id,x.qty FROM unnest(ids,amounts) AS x(id,qty)
    ON CONFLICT (cafe_item_id,raw_material_id) DO UPDATE SET quantity_required=excluded.quantity_required;
  RETURN target;
END $$;
REVOKE EXECUTE ON FUNCTION public.inventory_save_recipe(uuid,text,uuid[],numeric[]) FROM PUBLIC;

CREATE ROLE fitpod_m05_entries NOLOGIN;
GRANT USAGE ON SCHEMA public TO fitpod_m05_entries;
GRANT SELECT(id,name,unit,current_quantity,minimum_quantity,is_active),
  INSERT(id,name,unit,current_quantity,minimum_quantity,is_active),
  UPDATE(name,current_quantity,minimum_quantity,is_active) ON public.raw_materials TO fitpod_m05_entries;
GRANT SELECT(legacy_id,material_id,source_category,source_unit_cost,source_supplier),
  INSERT(legacy_id,material_id,source_name,source_category,source_unit,source_unit_cost,source_supplier,source_schema),
  UPDATE(source_category,source_unit_cost,source_supplier) ON public.inventory_material_map TO fitpod_m05_entries;
GRANT SELECT(legacy_name),INSERT(legacy_name,source_schema)
  ON public.inventory_material_categories,public.inventory_measurement_units TO fitpod_m05_entries;
GRANT SELECT(id,material_id,kind,reference,occurred_at,quantity,detail,note,recorded_by,recorded_unit_cost),
  INSERT(legacy_id,material_id,kind,reference,occurred_at,quantity,detail,note,recorded_by,recorded_unit_cost,
    source_occurred_at,source_schema,source_table,source_timezone)
  ON public.inventory_movements TO fitpod_m05_entries;
GRANT SELECT(id,cafe_item_id,raw_material_id,quantity_required) ON public.recipe_items TO fitpod_m05_entries;
GRANT SELECT(id,name,category_id,category,description,selling_price,image_url,is_available,deleted_at,created_at,updated_at)
  ON public.cafe_items TO fitpod_m05_entries;
GRANT SELECT(id,name,is_active) ON public.cafe_categories TO fitpod_m05_entries;
GRANT EXECUTE ON FUNCTION public.inventory_save_recipe(uuid,text,uuid[],numeric[]) TO fitpod_m05_entries;
GRANT fitpod_m05_entries TO fitpod_shared_runtime;
COMMIT;
