// Demo seed data for Module 05. Replace with API calls later (see README).
import { dayOffset, recipeCost } from './inventoryHelpers';

// Cafe menu items belong to Module 04 (read-only here).
export const menuItems = [
  { id: 'c1', name: 'Chocolate Protein Shake', category: 'Shakes', price: 850 },
  { id: 'c2', name: 'Chicken Power Bowl', category: 'Meals', price: 1250 },
  { id: 'c3', name: 'Iced Latte', category: 'Coffee', price: 650 },
  { id: 'c4', name: 'Peanut Energy Bar', category: 'Snacks', price: 450 },
  { id: 'c5', name: 'Banana Oat Smoothie', category: 'Shakes', price: 700 },
  { id: 'c6', name: 'Green Detox Smoothie', category: 'Shakes', price: 750 },
  { id: 'c7', name: 'Quinoa Veggie Bowl', category: 'Meals', price: 1100 },
];

// [id, code, name, category, unit, stock, min, unitCost, supplier, expiry in days (null = none)]
const MATERIALS = [
  ['m1', 'RM-001', 'Whey Protein Powder', 'Supplements', 'g', 4200, 1500, 14, 'NutriLanka Supplies', 240],
  ['m2', 'RM-002', 'Cocoa Powder', 'Dry goods', 'g', 1800, 500, 6.5, 'Ceylon Pantry', 180],
  ['m3', 'RM-003', 'Fresh Milk', 'Dairy', 'ml', 18000, 8000, 0.26, 'Highland Dairy', 4],
  ['m4', 'RM-004', 'Chicken Breast', 'Meat & poultry', 'g', 6500, 4000, 1.45, 'Prima Fresh', 3],
  ['m5', 'RM-005', 'Quinoa', 'Grains', 'g', 3200, 1500, 2.4, 'Ceylon Pantry', 300],
  ['m6', 'RM-006', 'Broccoli', 'Vegetables', 'g', 1800, 2000, 0.9, 'Green Valley Farm', 2],
  ['m7', 'RM-007', 'Avocado', 'Fruits', 'pcs', 14, 20, 120, 'Green Valley Farm', 3],
  ['m8', 'RM-008', 'Espresso Beans', 'Coffee', 'g', 2400, 1000, 4.2, 'Hill Country Roasters', 120],
  ['m9', 'RM-009', 'Rolled Oats', 'Grains', 'g', 5200, 2000, 0.55, 'Ceylon Pantry', 200],
  ['m10', 'RM-010', 'Roasted Peanuts', 'Nuts & seeds', 'g', 900, 1200, 2.8, 'Ceylon Pantry', 90],
  ['m11', 'RM-011', 'Natural Honey', 'Sweeteners', 'ml', 2600, 800, 3.1, 'Bee Garden', 365],
  ['m12', 'RM-012', 'Bananas', 'Fruits', 'pcs', 40, 25, 22, 'Green Valley Farm', 2],
  ['m13', 'RM-013', 'Spinach', 'Vegetables', 'g', 0, 800, 0.6, 'Green Valley Farm', null],
  ['m14', 'RM-014', 'Cherry Tomatoes', 'Vegetables', 'g', 1400, 600, 1.1, 'Green Valley Farm', -1],
  ['m15', 'RM-015', 'Takeaway Cups', 'Packaging', 'pcs', 260, 150, 14, 'PackWell Supplies', null],
  ['m16', 'RM-016', 'Meal Boxes', 'Packaging', 'pcs', 120, 80, 38, 'PackWell Supplies', null],
];

const RECIPES = {
  c1: [['m1', 25], ['m2', 10], ['m3', 250], ['m11', 10], ['m15', 1]],
  c2: [['m4', 180], ['m5', 120], ['m6', 80], ['m7', 0.5], ['m14', 50], ['m16', 1]],
  c3: [['m8', 18], ['m3', 200], ['m15', 1]],
  c4: [['m9', 30], ['m10', 25], ['m11', 12]],
  c5: [['m12', 2], ['m9', 30], ['m3', 200], ['m11', 15], ['m15', 1]],
  c6: [['m13', 60], ['m12', 1], ['m7', 0.5], ['m11', 10], ['m15', 1]],
};

// [ref, day offset, supplier, invoice, lines [materialId, qty, unitCost, expiry days from purchase]]
const PURCHASES = [
  ['PUR-1001', -18, 'NutriLanka Supplies', 'NL-20418', [['m1', 2000, 13.8, 240]]],
  ['PUR-1002', -14, 'Ceylon Pantry', 'CP-7731', [['m2', 1000, 6.4, 200], ['m5', 2000, 2.35, 300], ['m9', 3000, 0.55, 220], ['m10', 1500, 2.7, 100]]],
  ['PUR-1003', -9, 'Prima Fresh', 'PF-5520', [['m4', 5000, 1.42, 5]]],
  ['PUR-1004', -6, 'Green Valley Farm', 'GV-0914', [['m6', 3000, 0.88, 4], ['m7', 30, 118, 5], ['m12', 60, 21, 4], ['m13', 2000, 0.58, 3], ['m14', 2000, 1.05, 5]]],
  ['PUR-1005', -4, 'Highland Dairy', 'HD-2281', [['m3', 20000, 0.25, 7]]],
  ['PUR-1006', -2, 'PackWell Supplies', 'PW-3306', [['m15', 200, 13.5, null], ['m16', 100, 37, null]]],
];

// [id, day offset, materialId, qty, reason, note]
const WASTAGE = [
  ['W-001', -1, 'm3', 1500, 'Expired', 'Milk past use-by date'],
  ['W-002', -2, 'm12', 6, 'Spoiled', 'Overripe bananas'],
  ['W-003', -3, 'm6', 400, 'Spoiled', 'Wilted broccoli'],
  ['W-004', -5, 'm1', 80, 'Spilled', 'Dropped scoop during prep'],
  ['W-005', -8, 'm4', 350, 'Preparation error', 'Overcooked batch'],
  ['W-006', -11, 'm7', 4, 'Spoiled', 'Over-ripe avocados'],
  ['W-007', -16, 'm14', 300, 'Expired', ''],
  ['W-008', -22, 'm13', 500, 'Spoiled', 'Spinach turned in the fridge'],
];

// [ref, day offset, time, itemId, servings]
const ORDERS = [
  ['CF-1041', -1, '09:14', 'c1', 2],
  ['CF-1042', -1, '12:40', 'c2', 3],
  ['CF-1043', -1, '17:05', 'c3', 4],
  ['CF-1044', -1, '19:20', 'c4', 3],
  ['CF-1045', 0, '08:35', 'c3', 2],
  ['CF-1046', 0, '09:50', 'c5', 2],
  ['CF-1047', 0, '10:18', 'c1', 1],
];

const STAFF = 'D. Fernando';

export function seedDb() {
  const materials = MATERIALS.map(([id, code, name, category, unit, stock, minStock, unitCost, supplier, exp]) => ({
    id, code, name, category, unit, stock, minStock, unitCost, supplier,
    expiry: exp === null ? null : dayOffset(exp),
    active: true,
  }));

  const recipes = Object.fromEntries(
    Object.entries(RECIPES).map(([k, v]) => [k, v.map(([materialId, qty]) => ({ materialId, qty }))])
  );

  const purchases = PURCHASES.map(([ref, off, supplier, invoice, lines]) => {
    const ls = lines.map(([materialId, qty, unitCost, exp]) => ({
      materialId, qty, unitCost, expiry: exp === null ? '' : dayOffset(off + exp),
    }));
    return { id: ref, date: dayOffset(off), supplier, invoice, lines: ls, total: ls.reduce((s, l) => s + l.qty * l.unitCost, 0) };
  });

  const wastage = WASTAGE.map(([id, off, materialId, qty, reason, note]) => {
    const m = materials.find((x) => x.id === materialId);
    return { id, date: dayOffset(off), materialId, qty, reason, note, cost: qty * m.unitCost, by: STAFF };
  });

  const movements = [];
  let n = 1;
  const push = (date, time, materialId, type, qty, ref, note, by) =>
    movements.push({ id: `MV-${n++}`, date, time, materialId, type, qty, ref, note, by });

  purchases.forEach((p) =>
    p.lines.forEach((l) => push(p.date, '08:30', l.materialId, 'purchase', l.qty, p.id, p.supplier, STAFF))
  );
  wastage.forEach((w) => push(w.date, '16:10', w.materialId, 'wastage', -w.qty, w.id, w.reason, STAFF));
  push(dayOffset(-7), '18:00', 'm8', 'adjustment', -120, 'ADJ-001', 'Stock count correction', STAFF);
  push(dayOffset(-10), '18:00', 'm9', 'adjustment', 200, 'ADJ-002', 'Stock count correction', STAFF);
  ORDERS.forEach(([ref, off, time, itemId, servings]) =>
    (recipes[itemId] || []).forEach((ing) =>
      push(dayOffset(off), time, ing.materialId, 'order', -ing.qty * servings, ref, `${servings} × ${menuItems.find((i) => i.id === itemId).name}`, 'System')
    )
  );
  movements.sort((a, b) => (b.date + b.time).localeCompare(a.date + a.time));

  const expenses = [
    { id: 'E-001', date: dayOffset(-75), category: 'Rent', description: 'Cafe space rent', amount: 60000, period: 'monthly' },
    { id: 'E-002', date: dayOffset(-75), category: 'Staff wages', description: 'Cafe staff wages', amount: 95000, period: 'monthly' },
    { id: 'E-003', date: dayOffset(-75), category: 'Utilities', description: 'Electricity & water', amount: 22000, period: 'monthly' },
    { id: 'E-004', date: dayOffset(-75), category: 'Software', description: 'POS subscription', amount: 4500, period: 'monthly' },
    { id: 'E-005', date: dayOffset(-12), category: 'Maintenance', description: 'Blender motor repair', amount: 6500, period: 'one-time' },
    { id: 'E-006', date: dayOffset(-6), category: 'Cleaning', description: 'Cleaning supplies', amount: 3800, period: 'one-time' },
    { id: 'E-007', date: dayOffset(-20), category: 'Marketing', description: 'Social media ads', amount: 9000, period: 'one-time' },
  ];

  return {
    materials,
    categories: ['Dairy', 'Meat & poultry', 'Vegetables', 'Fruits', 'Grains', 'Dry goods', 'Supplements', 'Coffee', 'Nuts & seeds', 'Sweeteners', 'Packaging'],
    units: ['g', 'kg', 'ml', 'l', 'pcs'],
    recipes,
    purchases,
    wastage,
    movements,
    expenses,
    processedOrders: ORDERS.map((o) => o[0]),
    ackAlerts: [],
    settings: { expiryWarnDays: 7 },
  };
}

export const recipeCostFor = (itemId, db) => recipeCost(db.recipes[itemId] || [], db.materials);
