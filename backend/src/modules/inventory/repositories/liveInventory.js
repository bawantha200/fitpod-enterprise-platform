// Live M05 reads. The isolated m05_demo repository is intentionally kept in
// sampleInventory.js for disposable route tests and never used here.
const grantsFor = permissions => {
  const has = code => permissions.includes('inventory.' + code);
  return {
    overview: has('stock.read'),
    materials: has('materials.read') && has('stock.read'),
    stock: has('stock.read') && has('movements.read'),
    recipes: has('recipes.read'),
    purchases: has('purchases.read'),
    wastage: has('waste.read'),
    alerts: has('alerts.read'),
    reports: permissions.includes('operations.inventory_reports.read'),
  };
};

// Shared readers retain SELECT on these three tables after Cafe payment cutover.
// Inventory never needs a checkout connection, customer records or financial fields.
async function completedOrders(db, offset) {
  const {rows} = await db.query(`WITH batch AS (
    SELECT id,order_number,order_type,updated_at FROM public.cafe_orders
    WHERE status='COMPLETED' AND order_type IN ('WALK_IN','PRE_ORDER')
    ORDER BY updated_at DESC,order_number DESC LIMIT 200 OFFSET $1
  )
  SELECT o.id,o.order_number::text AS "orderNumber",'completed' AS status,
    CASE WHEN o.order_type='WALK_IN' THEN 'walk_in' ELSE 'mobile' END AS source,
    (SELECT max(h.created_at) FROM public.cafe_order_status_history h
      WHERE h.order_id=o.id AND h.status='COMPLETED') AS "completedAt",
    COALESCE((SELECT json_agg(json_build_object('name',coalesce(l.item_name,i.name,'Unavailable item'),
      'quantity',l.quantity) ORDER BY l.id)
      FROM public.order_items l LEFT JOIN public.cafe_items i ON i.id=l.item_id
      WHERE l.order_id=o.id),'[]'::json) AS items
  FROM batch o ORDER BY o.updated_at DESC,o.order_number DESC`,[offset]);
  return {status:200,data:rows};
}

async function liveInventory(db, page, permissions, offset = 0) {
  const grants = grantsFor(permissions);
  if (page === 'cafe-orders') {
    if (!grants.stock || !permissions.includes('cafe.orders.read')) return {status:403};
    return completedOrders(db,offset);
  }
  if (!Object.hasOwn(grants, page)) return { status: 404 };
  if (!grants[page]) return { status: 403 };

  const stock = ['alerts', 'reports'].includes(page) || permissions.includes('inventory.stock.read');
  const wasteCost = page === 'wastage' && grants.materials && permissions.includes('inventory.waste.record');
  const materialCosts = ['materials', 'reports'].includes(page) ||
    (page === 'purchases' && grants.materials && permissions.includes('inventory.purchases.record'));
  const lookupRequested = page === 'materials' ||
    (page === 'recipes' && grants.materials && permissions.includes('inventory.materials.create'));
  let supplierReadable = false;
  let lookupsReadable = false;
  if (materialCosts || lookupRequested) {
    const { rows: [access] } = await db.query(`SELECT
      has_column_privilege('public.inventory_material_map', 'source_supplier', 'SELECT') AS supplier,
      has_column_privilege(to_regclass('public.inventory_material_categories'), 'legacy_name', 'SELECT')
        AND has_column_privilege(to_regclass('public.inventory_measurement_units'), 'legacy_name', 'SELECT') AS lookups`);
    supplierReadable = access.supplier;
    lookupsReadable = access.lookups;
  }
  const { rows: materials } = await db.query(`SELECT m.id, map.legacy_id AS code, map.legacy_id AS "legacyId", m.name,
      map.source_category AS category, m.unit, m.is_active AS active,
      ${materialCosts || wasteCost ? 'map.source_unit_cost::float AS "unitCost"' : 'NULL::float AS "unitCost"'}
      ${materialCosts ? (supplierReadable ? ', map.source_supplier AS supplier' : ', NULL::text AS supplier') : ''}
      ${stock ? ', m.current_quantity::float AS stock, m.minimum_quantity::float AS "minStock"' : ''}
    FROM public.raw_materials m
    LEFT JOIN public.inventory_material_map map ON map.material_id = m.id
    ${page === 'alerts' ? 'WHERE m.current_quantity <= m.minimum_quantity' : ''}
    ORDER BY lower(m.name), m.id`);

  const data = { materials, menuItems: [], recipes: {}, standaloneRecipes: [] };
  if (lookupRequested && lookupsReadable) {
    const {rows} = await db.query(`SELECT legacy_name AS name, 'categories' AS list FROM public.inventory_material_categories
      UNION ALL SELECT legacy_name, 'units' FROM public.inventory_measurement_units ORDER BY name`);
    data.categories = [];
    data.units = [];
    for (const {list,name} of rows) data[list].push(name);
  }
  // Live report export requires the separate export permission. A read grant
  // alone must never enable a financial-data download.
  if (page === 'reports' && permissions.includes('operations.inventory_reports.export')) data.allowExport = true;

  if (page === 'recipes' || (['overview', 'materials'].includes(page) && permissions.includes('inventory.recipes.read'))) {
    // Cafe-linked recipes are canonical. The forward M05 migration links the
    // reviewed candidate and creates unavailable Cafe items for unmatched names.
    const { rows: menuItems } = await db.query(`SELECT i.id, i.name, i.category_id AS "categoryId",
        i.category, i.description, i.selling_price::float AS "sellingPrice",
        i.image_url AS "imageUrl", i.is_available AS "isAvailable", i.deleted_at AS "deletedAt",
        i.created_at AS "createdAt", i.updated_at AS "updatedAt", c.name AS "categoryName"
      FROM public.cafe_items i
      JOIN public.cafe_categories c ON c.id = i.category_id
      WHERE i.deleted_at IS NULL AND c.is_active
        AND EXISTS (SELECT 1 FROM public.recipe_items p WHERE p.cafe_item_id = i.id)
      ORDER BY lower(i.name), i.id`);
    data.menuItems = menuItems;
    const { rows: cafeRows } = await db.query(`SELECT cafe_item_id AS "itemId", raw_material_id AS "materialId",
        quantity_required::float AS qty FROM public.recipe_items ORDER BY cafe_item_id, id`);
    for (const { itemId, materialId, qty } of cafeRows) (data.recipes[itemId] ??= []).push({ materialId, qty });
  }

  const includePurchases = page === 'purchases' || page === 'reports' || (page === 'overview' && grants.purchases);
  const includeWaste = page === 'wastage' || page === 'reports' || (page === 'overview' && grants.wastage);
  const includeMoves = page === 'stock' || page === 'reports'
    || (['overview', 'materials'].includes(page) && permissions.includes('inventory.movements.read'));
  if (includePurchases || includeWaste || includeMoves) {
    const kinds = includeMoves ? ['purchase', 'adjustment', 'order', 'wastage', 'usage'] : [
      ...(includePurchases ? ['purchase'] : []), ...(includeWaste ? ['wastage'] : []),
    ];
    const { rows } = await db.query(`SELECT a.id, a.material_id AS "materialId", a.kind AS type,
      a.reference AS ref, a.quantity::float AS qty, a.detail, a.note, a.recorded_by AS by,
      a.recorded_unit_cost::float AS "unitCost", a.occurred_at AS "occurredAt"
      FROM public.inventory_movements a
      JOIN public.raw_materials m ON m.id = a.material_id
      WHERE a.kind = ANY($1::text[]) ORDER BY replace(a.occurred_at, 'T', ' ') DESC, a.id`, [kinds]);
    const receipts = new Map();
    data.movements = [];
    data.wastage = [];
    for (const { unitCost, occurredAt, ...move } of rows) {
      const timestamp = String(occurredAt ?? '');
      const date = timestamp.slice(0, 10);
      const time = timestamp.slice(11, 16);
      const { ref, materialId, qty, note, by } = move;
      const cost = unitCost == null ? null : Math.abs(qty * unitCost);
      if (includeMoves) {
        const financial = page === 'reports' || (move.type === 'purchase' ? grants.purchases
          : move.type === 'wastage' ? grants.wastage : grants.materials);
        data.movements.push({ ...move, unitCost: financial ? unitCost : null, occurredAt, date, time, by,
          ...(move.type === 'purchase' && move.detail && !financial ? {detail:null, note:null} : {}) });
      }
      if (includePurchases && move.type === 'purchase') {
        if (!receipts.has(ref)) receipts.set(ref, { id: ref, date, by, supplier: move.detail || note || 'Unknown', invoice: move.detail ? note : null, lines: [], total: 0 });
        const receipt = receipts.get(ref);
        receipt.lines.push({ materialId, qty, unitCost });
        if (cost != null) receipt.total += cost;
      }
      if (includeWaste && move.type === 'wastage') {
        data.wastage.push({ id: ref, date, time, by, materialId, qty: -qty, reason: move.detail || note, note: move.detail ? note : null, cost });
      }
    }
    data.purchases = [...receipts.values()];
  }
  return { status: 200, data };
}

module.exports = { liveInventory, grantsFor };
