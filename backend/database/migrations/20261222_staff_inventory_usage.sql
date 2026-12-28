-- Follow 20261222_staff_inventory_writes.sql. Existing materials have no recorded creation time.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '20s';
SELECT pg_advisory_xact_lock(46190, 5);
CREATE TABLE m05_demo.material_categories (name text PRIMARY KEY CHECK(length(btrim(name)) BETWEEN 1 AND 100));
CREATE TABLE m05_demo.measurement_units (name text PRIMARY KEY CHECK(length(btrim(name)) BETWEEN 1 AND 24));
CREATE UNIQUE INDEX material_category_ci ON m05_demo.material_categories(lower(btrim(name)));
CREATE UNIQUE INDEX measurement_unit_ci ON m05_demo.measurement_units(lower(btrim(name)));
INSERT INTO m05_demo.material_categories SELECT DISTINCT category FROM m05_demo.raw_materials;
INSERT INTO m05_demo.material_categories VALUES ('Dairy'),('Fruit'),('Vegetables'),('Grains'),('Dry goods'),
  ('Beverages'),('Other'),('Supplements'),('Spreads') ON CONFLICT DO NOTHING;
INSERT INTO m05_demo.measurement_units VALUES ('pcs'),('g'),('ml');
ALTER TABLE m05_demo.raw_materials
  ADD COLUMN created_at timestamptz,
  DROP CONSTRAINT raw_materials_unit_check,
  ADD FOREIGN KEY (unit) REFERENCES m05_demo.measurement_units(name),
  ADD FOREIGN KEY (category) REFERENCES m05_demo.material_categories(name);
ALTER TABLE m05_demo.raw_materials ALTER COLUMN created_at SET DEFAULT clock_timestamp();
ALTER TABLE m05_demo.movements
  DROP CONSTRAINT inventory_movement_kind, DROP CONSTRAINT inventory_movement_sign,
  ADD CONSTRAINT inventory_movement_kind CHECK(kind IN ('purchase','order','wastage','adjustment','usage')),
  ADD CONSTRAINT inventory_movement_sign CHECK(
    (kind IN ('purchase','adjustment') AND quantity > 0)
    OR (kind IN ('order','wastage','usage') AND quantity < 0)
  );
COMMIT;
