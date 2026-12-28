BEGIN;
SET LOCAL lock_timeout = '3s';
SELECT pg_advisory_xact_lock(46190, 5);
LOCK TABLE m05_demo.raw_materials, m05_demo.movements, m05_demo.material_categories, m05_demo.measurement_units IN ACCESS EXCLUSIVE MODE;
DO $$
BEGIN
  IF EXISTS (SELECT FROM m05_demo.raw_materials WHERE created_at IS NOT NULL)
    OR EXISTS (SELECT FROM m05_demo.movements WHERE kind='usage')
    OR EXISTS (SELECT FROM m05_demo.measurement_units WHERE name NOT IN ('pcs','g','ml'))
    OR EXISTS (SELECT FROM m05_demo.material_categories WHERE name NOT IN
      ('Dairy','Fruit','Vegetables','Grains','Dry goods','Beverages','Other','Supplements','Spreads')) THEN
    RAISE EXCEPTION 'Inventory records or custom options exist. Refusing rollback.';
  END IF;
END $$;
ALTER TABLE m05_demo.raw_materials DROP COLUMN created_at, DROP CONSTRAINT raw_materials_unit_fkey,
  DROP CONSTRAINT raw_materials_category_fkey, ADD CONSTRAINT raw_materials_unit_check CHECK(unit IN ('pcs','g','ml'));
DROP TABLE m05_demo.material_categories, m05_demo.measurement_units;
ALTER TABLE m05_demo.movements DROP CONSTRAINT inventory_movement_kind, DROP CONSTRAINT inventory_movement_sign,
  ADD CONSTRAINT inventory_movement_kind CHECK(kind IN ('purchase','order','wastage','adjustment')),
  ADD CONSTRAINT inventory_movement_sign CHECK(
    (kind IN ('purchase','adjustment') AND quantity > 0) OR (kind IN ('order','wastage') AND quantity < 0));
COMMIT;
