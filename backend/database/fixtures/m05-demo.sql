-- Optional seed after 20261222_staff_inventory_isolated.sql. Run once on an empty schema.
BEGIN;
INSERT INTO m05_demo.raw_materials VALUES
  ('RM-001','Fresh milk','Dairy','ml',0.52),
  ('RM-002','Banana','Fruit','pcs',45),
  ('RM-003','Rolled oats','Grains','g',0.95),
  ('RM-004','Whey protein','Supplements','g',12),
  ('RM-005','Peanut butter','Spreads','g',3.2),
  ('RM-006','Greek yogurt','Dairy','g',1.8),
  ('RM-007','Frozen strawberries','Fruit','g',2.5),
  ('RM-008','Coffee beans','Beverages','g',5.5),
  ('RM-009','Cocoa powder','Dry goods','g',3.8),
  ('RM-010','Honey','Spreads','g',2.2),
  ('RM-011','Chia seeds','Dry goods','g',2.4),
  ('RM-012','Mango','Fruit','g',0.8);
INSERT INTO m05_demo.stock VALUES
  ('RM-001',6000,1500), ('RM-002',5,8), ('RM-003',2200,500),
  ('RM-004',900,300), ('RM-005',200,250), ('RM-006',1800,500),
  ('RM-007',0,400), ('RM-008',800,200), ('RM-009',150,150),
  ('RM-010',550,100), ('RM-011',400,100), ('RM-012',1500,300);
INSERT INTO m05_demo.recipes VALUES
  ('R-01','Banana oat smoothie','Smoothies'),
  ('R-02','Chocolate protein shake','Shakes'),
  ('R-03','Iced latte','Coffee'),
  ('R-04','Strawberry yogurt bowl','Bowls'),
  ('R-05','Mango chia bowl','Bowls');
INSERT INTO m05_demo.recipe_items VALUES
  ('R-01','RM-001',200), ('R-01','RM-002',1), ('R-01','RM-003',40), ('R-01','RM-005',15),
  ('R-02','RM-001',250), ('R-02','RM-004',30), ('R-02','RM-009',10),
  ('R-03','RM-008',18), ('R-03','RM-001',180),
  ('R-04','RM-006',150), ('R-04','RM-007',80), ('R-04','RM-010',10),
  ('R-05','RM-006',150), ('R-05','RM-012',100), ('R-05','RM-011',15);
COMMIT;
