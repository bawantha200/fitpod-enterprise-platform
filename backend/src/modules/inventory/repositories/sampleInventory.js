// Fixed read-only queries. Never fall back to the live inventory tables.
async function sampleInventory(db, page, permissions) {
  const has = code => permissions.includes('inventory.' + code);
  const grants = {
    overview: has('stock.read'), materials: has('materials.read') && has('stock.read'),
    stock: has('stock.read') && has('movements.read'), recipes: has('recipes.read'),
    purchases: has('purchases.read'), wastage: has('waste.read'), alerts: has('alerts.read'),
    reports: permissions.includes('operations.inventory_reports.read'),
  };
  if (!Object.hasOwn(grants, page)) return { status: 404 };
  if (!grants[page]) return { status: 403 };
  const stock = ['alerts', 'reports'].includes(page) || has('stock.read');
  const { rows: materials } = await db.query(`SELECT m.id, m.id AS code, m.name, m.category, m.unit, true AS active
      ${['materials', 'reports'].includes(page) ? ', m.unit_cost::float AS "unitCost"' : ''}
      ${stock ? ', s.quantity::float AS stock, s.minimum::float AS "minStock"' : ''}
    FROM m05_demo.raw_materials m
    ${stock ? 'JOIN m05_demo.stock s ON s.material_id = m.id' : ''}
    ${page === 'alerts' ? 'WHERE s.quantity <= s.minimum' : ''}
    ORDER BY m.name`);
  const data = { materials, menuItems: [], recipes: {} };
  // Only the isolated fixture report can be printed or downloaded by its readers.
  // Live inventory exports require their own authorization.
  if (page === 'reports') data.allowExport = true;
  if (page === 'recipes' || (['overview','materials'].includes(page) && has('recipes.read'))) {
    const { rows } = await db.query(`SELECT r.id, r.name, r.category AS "categoryName",
        json_agg(json_build_object('materialId', i.material_id, 'qty', i.quantity)
          ORDER BY i.material_id) AS ingredients
      FROM m05_demo.recipes r JOIN m05_demo.recipe_items i ON i.recipe_id = r.id
      GROUP BY r.id, r.name, r.category ORDER BY r.name`);
    for (const { ingredients, ...item } of rows) {
      data.menuItems.push(item);
      data.recipes[item.id] = ingredients;
    }
  }
  const includePurchases = page === 'purchases' || page === 'reports' || (page === 'overview' && grants.purchases);
  const includeWaste = page === 'wastage' || page === 'reports' || (page === 'overview' && grants.wastage);
  const includeMoves = page === 'stock' || page === 'reports'
    || (['overview','materials'].includes(page) && has('movements.read'));
  if (includePurchases || includeWaste || includeMoves) {
    const kinds = includeMoves ? ['purchase','wastage','order'] : [
      ...(includePurchases ? ['purchase'] : []), ...(includeWaste ? ['wastage'] : []),
    ];
    const { rows } = await db.query(`SELECT a.id, a.material_id AS "materialId", a.kind AS type,
      a.reference AS ref, a.quantity::float AS qty, a.detail AS note,
      to_char(a.occurred_at,'YYYY-MM-DD') AS date, to_char(a.occurred_at,'HH24:MI') AS time,
      m.unit_cost::float AS "unitCost", abs(a.quantity * m.unit_cost)::float AS cost
      FROM m05_demo.movements a JOIN m05_demo.raw_materials m ON m.id=a.material_id
      WHERE a.kind = ANY($1::text[]) ORDER BY a.occurred_at DESC, a.id`, [kinds]);
    const receipts = new Map();
    data.movements = [];
    data.wastage = [];
    for (const { unitCost, cost, ...move } of rows) {
      const { ref, materialId, qty, date, time, note } = move;
      const by = '—'; // No actor is recorded on these movements.
      if (includeMoves) data.movements.push({ ...move, by });
      if (includePurchases && move.type === 'purchase') {
        if (!receipts.has(ref)) receipts.set(ref, { id: ref, date, by, supplier: note, lines: [], total: 0 });
        const receipt = receipts.get(ref);
        receipt.lines.push({ materialId, qty, unitCost });
        receipt.total += cost;
      }
      if (includeWaste && move.type === 'wastage') {
        data.wastage.push({ id: ref, date, time, by, materialId, qty: -qty, reason: note, cost });
      }
    }
    data.purchases = [...receipts.values()];
  }
  return { status: 200, data };
}

module.exports = { sampleInventory };
