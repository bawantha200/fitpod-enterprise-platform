-- Only the isolated M05 inventory schema. Run after 20261222_staff_inventory_isolated.sql.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '20s';
SELECT pg_advisory_xact_lock(46190, 5);

ALTER TABLE m05_demo.raw_materials ADD COLUMN supplier text;
ALTER TABLE m05_demo.movements
  ADD COLUMN note text,
  ADD COLUMN recorded_by text,
  DROP CONSTRAINT movements_kind_check,
  DROP CONSTRAINT movements_check,
  ADD CONSTRAINT inventory_movement_kind CHECK (kind IN ('purchase','order','wastage','adjustment')),
  ADD CONSTRAINT inventory_movement_sign CHECK (
    (kind IN ('purchase','adjustment') AND quantity > 0)
    OR (kind IN ('order','wastage') AND quantity < 0)
  );
CREATE UNIQUE INDEX inventory_material_name_ci ON m05_demo.raw_materials (lower(btrim(name)));
CREATE UNIQUE INDEX inventory_recipe_name_ci ON m05_demo.recipes (lower(btrim(name)));
COMMIT;
