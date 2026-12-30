BEGIN;
SET LOCAL lock_timeout='4s';
DO $guard$
BEGIN
  IF NOT ((current_database()='postgres' AND current_user='fitpod_fixture'
           AND inet_server_addr()='127.0.0.1'::inet)
       OR (current_database()='fitpod_db'
           AND coalesce(current_setting('neon.branch_id',true),'')='br-green-sunset-ao1gag58'
           AND current_setting('fitpod.m05_approval',true) IS NOT DISTINCT FROM 'apply-saves')) THEN
    RAISE EXCEPTION 'M05 target or approval mismatch';
  END IF;
END $guard$;
-- Alternative to the unapplied runtime proposal for the verified varchar(30) schema.
DO $$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname='fitpod_shared_runtime'
    AND NOT rolsuper AND NOT rolbypassrls AND rolinherit)
    OR NOT EXISTS (SELECT FROM pg_attribute WHERE attrelid='public.raw_materials'::regclass
      AND attname='unit' AND format_type(atttypid,atttypmod)='character varying(30)')
    OR to_regrole('fitpod_m05_entries') IS NOT NULL THEN
    RAISE EXCEPTION 'Unexpected Inventory baseline';
  END IF;
END $$;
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
    BEGIN
      SELECT id INTO STRICT target FROM public.cafe_items
        WHERE lower(trim(name))=lower(trim(title)) AND deleted_at IS NULL;
    EXCEPTION WHEN no_data_found THEN target := NULL;
      WHEN too_many_rows THEN RETURN NULL;
    END;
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

CREATE ROLE fitpod_m05_saves NOLOGIN;
GRANT SELECT(legacy_name) ON public.inventory_material_categories,public.inventory_measurement_units TO fitpod_m05_saves;
GRANT SELECT(source_supplier) ON public.inventory_material_map TO fitpod_m05_saves;
GRANT UPDATE(current_quantity) ON public.raw_materials TO fitpod_m05_saves;
GRANT INSERT(legacy_id,material_id,kind,reference,occurred_at,quantity,detail,note,recorded_by,recorded_unit_cost,
  source_occurred_at,source_schema,source_table,source_timezone) ON public.inventory_movements TO fitpod_m05_saves;
GRANT EXECUTE ON FUNCTION public.inventory_save_recipe(uuid,text,uuid[],numeric[]) TO fitpod_m05_saves;
GRANT fitpod_m05_saves TO fitpod_shared_runtime;
COMMIT;
