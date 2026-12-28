BEGIN;
SET LOCAL lock_timeout = '4s';
SELECT pg_advisory_xact_lock(46190, 5);
ALTER TABLE m05_demo.raw_materials ADD COLUMN active boolean NOT NULL DEFAULT true;
ALTER TABLE m05_demo.movements ADD COLUMN recorded_unit_cost numeric(12,3) CHECK (recorded_unit_cost > 0);
UPDATE m05_demo.movements a SET recorded_unit_cost=m.unit_cost
FROM m05_demo.raw_materials m WHERE m.id=a.material_id;
COMMIT;
