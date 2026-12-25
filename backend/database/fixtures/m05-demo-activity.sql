-- Optional activity seed after m05-demo.sql. Run once.
BEGIN;
SET LOCAL TIME ZONE 'Asia/Colombo';
INSERT INTO m05_demo.movements (material_id, kind, reference, occurred_at, quantity, detail)
SELECT i.material_id, 'order', o.reference, CURRENT_DATE - o.days_ago + time '12:30',
       -i.quantity * o.servings, o.servings || ' × ' || r.name
FROM (VALUES ('CAFE-101','R-01',3,4), ('CAFE-102','R-02',2,3),
             ('CAFE-103','R-03',4,2), ('CAFE-104','R-04',2,2),
             ('CAFE-105','R-05',3,1)) AS o(reference, recipe_id, servings, days_ago)
JOIN m05_demo.recipes r ON r.id = o.recipe_id
JOIN m05_demo.recipe_items i ON i.recipe_id = r.id;

INSERT INTO m05_demo.movements (material_id, kind, reference, occurred_at, quantity, detail) VALUES
  ('RM-001','wastage','W-001',CURRENT_DATE - 3 + time '14:15',-200,'Spilled'),
  ('RM-002','wastage','W-002',CURRENT_DATE - 2 + time '15:10',-2,'Damaged'),
  ('RM-007','wastage','W-003',CURRENT_DATE - 1 + time '09:20',-40,'Spoiled');

-- Derive initial deliveries so the ledger ends at the original seeded balances.
WITH deliveries AS (
  SELECT s.material_id, s.quantity - COALESCE(sum(m.quantity), 0) AS received,
    CASE WHEN r.category='Dairy' THEN 1 WHEN r.category='Fruit' THEN 2 ELSE 3 END AS batch
  FROM m05_demo.stock s JOIN m05_demo.raw_materials r ON r.id=s.material_id
  LEFT JOIN m05_demo.movements m ON m.material_id=s.material_id
  GROUP BY s.material_id, s.quantity, r.category
)
INSERT INTO m05_demo.movements (material_id, kind, reference, occurred_at, quantity, detail)
SELECT material_id, 'purchase', 'PUR-00' || batch, CURRENT_DATE - (9 - batch) + time '08:00',
       received, (ARRAY['Hill Country Dairy','Orchard Produce','Pantry Supplies'])[batch]
FROM deliveries;
COMMIT;
