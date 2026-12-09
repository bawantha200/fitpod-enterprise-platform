import { recipeCost, sum } from './inventoryHelpers';

// Profit analysis for the last `days` days.
// Revenue = units × price. Ingredient cost (COGS) = units × current recipe cost.
// Monthly expenses are prorated per day; one-time expenses count on their date.
export function analyse({ sales, menuItems, recipes, materials, wastage, expenses, days }) {
  const matById = Object.fromEntries(materials.map((m) => [m.id, m]));
  const range = sales.slice(-days);
  const startIso = range[0]?.date ?? '';
  const endIso = range[range.length - 1]?.date ?? '';

  const items = menuItems.map((i) => ({
    ...i,
    unitCost: recipeCost(recipes[i.id] || [], materials),
    units: 0,
    revenue: 0,
    cogs: 0,
  }));
  const byId = Object.fromEntries(items.map((i) => [i.id, i]));

  const daily = range.map((d) => {
    let revenue = 0;
    let cogs = 0;
    Object.entries(d.items).forEach(([id, q]) => {
      const it = byId[id];
      if (!it) return;
      it.units += q;
      it.revenue += q * it.price;
      it.cogs += q * it.unitCost;
      revenue += q * it.price;
      cogs += q * it.unitCost;
    });
    return { date: d.date, revenue, cogs, gross: revenue - cogs };
  });

  const revenue = sum(daily, (d) => d.revenue);
  const cogs = sum(daily, (d) => d.cogs);
  const gross = revenue - cogs;

  const catCost = {};
  items.forEach((it) => {
    if (!it.units) return;
    (recipes[it.id] || []).forEach((ing) => {
      const m = matById[ing.materialId];
      if (m) catCost[m.category] = (catCost[m.category] || 0) + ing.qty * m.unitCost * it.units;
    });
  });

  const wasteCost = sum(
    wastage.filter((w) => w.date >= startIso && w.date <= endIso),
    (w) => w.cost
  );

  let opex = 0;
  const expByCat = {};
  expenses.forEach((e) => {
    const amt =
      e.period === 'monthly'
        ? (range.filter((d) => d.date >= e.date).length * e.amount) / 30
        : e.date >= startIso && e.date <= endIso
          ? e.amount
          : 0;
    if (amt) {
      opex += amt;
      expByCat[e.category] = (expByCat[e.category] || 0) + amt;
    }
  });

  const net = gross - wasteCost - opex;
  const sold = items
    .filter((i) => i.units > 0)
    .map((i) => ({ ...i, profit: i.revenue - i.cogs, margin: i.revenue ? ((i.revenue - i.cogs) / i.revenue) * 100 : 0 }))
    .sort((a, b) => b.profit - a.profit);

  return {
    days,
    revenue,
    cogs,
    gross,
    grossMargin: revenue ? (gross / revenue) * 100 : 0,
    wasteCost,
    opex,
    net,
    netMargin: revenue ? (net / revenue) * 100 : 0,
    daily,
    items: sold,
    categoryCost: Object.entries(catCost).map(([label, value]) => ({ label, value })).sort((a, b) => b.value - a.value),
    expenseByCategory: Object.entries(expByCat).map(([label, value]) => ({ label, value })).sort((a, b) => b.value - a.value),
  };
}

// Ingredient consumption (qty + cost) from cafe sales over the last `days` days.
export function ingredientUsage({ sales, recipes, materials, days }) {
  const use = {};
  sales.slice(-days).forEach((d) => {
    Object.entries(d.items).forEach(([itemId, units]) => {
      (recipes[itemId] || []).forEach((ing) => {
        use[ing.materialId] = (use[ing.materialId] || 0) + ing.qty * units;
      });
    });
  });
  return Object.entries(use)
    .map(([materialId, qty]) => {
      const m = materials.find((x) => x.id === materialId);
      return m ? { materialId, name: m.name, unit: m.unit, qty, cost: qty * m.unitCost } : null;
    })
    .filter(Boolean)
    .sort((a, b) => b.cost - a.cost);
}
