BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '20s';
SELECT pg_advisory_xact_lock(46190, 5);
LOCK TABLE m05_demo.raw_materials, m05_demo.movements IN ACCESS EXCLUSIVE MODE;
DO $$
BEGIN
  IF EXISTS (SELECT FROM m05_demo.raw_materials WHERE supplier IS NOT NULL)
    OR EXISTS (SELECT FROM m05_demo.movements WHERE note IS NOT NULL OR recorded_by IS NOT NULL OR kind='adjustment') THEN
    RAISE EXCEPTION 'Inventory write data exists. Refusing rollback.';
  END IF;
END $$;
DROP INDEX m05_demo.inventory_material_name_ci, m05_demo.inventory_recipe_name_ci;
ALTER TABLE m05_demo.raw_materials DROP COLUMN supplier;
ALTER TABLE m05_demo.movements DROP COLUMN note, DROP COLUMN recorded_by,
  DROP CONSTRAINT inventory_movement_kind, DROP CONSTRAINT inventory_movement_sign,
  ADD CONSTRAINT movements_kind_check CHECK (kind IN ('purchase','order','wastage')),
  ADD CONSTRAINT movements_check CHECK (
    (kind = 'purchase' AND quantity > 0) OR (kind <> 'purchase' AND quantity < 0)
  );
COMMIT;
