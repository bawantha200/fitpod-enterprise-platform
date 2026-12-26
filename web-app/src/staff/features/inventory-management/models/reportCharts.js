import { stockState, fmtDate } from './inventoryHelpers.js';

export function reportCharts(materials, movements, materialId, from, to) {
  const stock = { ok: 0, low: 0, out: 0 };
  for (const m of materials) {
    if (m.active && (!materialId || m.id === materialId)) stock[stockState(m)]++;
  }

  // The movement ledger repeats "3 × Banana oat smoothie" on each ingredient.
  // Group by order and menu item before counting servings.
  const seen = new Set();
  const items = new Map();
  const days = new Map();
  let servings = 0;
  for (const m of movements) {
    if (m.type !== 'order' || m.qty >= 0 || !m.ref || !m.date ||
        (materialId && m.materialId !== materialId) || (from && m.date < from) || m.date > to) continue;
    const match = /^(\d+)\s*×\s*(.+)$/u.exec(m.note?.trim() ?? '');
    if (!match) continue;
    const count = Number(match[1]);
    const name = match[2];
    const key = JSON.stringify([m.ref, name]);
    if (!Number.isSafeInteger(count) || count < 1 || seen.has(key)) continue;
    seen.add(key);
    servings += count;
    items.set(name, (items.get(name) ?? 0) + count);
    days.set(m.date, (days.get(m.date) ?? 0) + count);
  }
  const ranked = Array.from(items, ([label, value]) => ({ label, value }))
    .sort((a,b) => b.value - a.value || a.label.localeCompare(b.label));
  const trend = Array.from(days).sort(([a],[b]) => a.localeCompare(b))
    .map(([date, value]) => ({ date, label: fmtDate(date), value }));
  return { stock, servings, ranked, trend };
}

export function activityCharts(type, records) {
  const charts = [];
  function group(title, key, amount, format, line = false) {
    const sums = new Map();
    for (const row of records) {
      const label = key(row) || 'Unspecified';
      sums.set(label, (sums.get(label) ?? 0) + amount(row));
    }
    const items = Array.from(sums, ([label, value]) => ({ label, value }));
    items.sort(line ? (a,b) => a.label.localeCompare(b.label) : (a,b) => b.value - a.value);
    charts.push({ title, items, format, line });
  }
  const date = r => r.date;
  if (type === 'purchases') {
    const spend = r => Math.round(r.total);
    group('Spend by supplier', r => r.supplier, spend, 'money');
    group('Purchase spend by date', date, spend, 'money', true);
  } else if (type === 'wastage') {
    const cost = r => Math.round(r.cost);
    group('Wastage cost by material', r => r.material, cost, 'money');
    group('Wastage cost by reason', r => r.reason, cost, 'money');
    group('Wastage cost by date', date, cost, 'money', true);
  } else if (type === 'movements') {
    group('Movements by type', r => r.type, () => 1, 'count');
    group('Stock movements by date', date, () => 1, 'count', true);
  } else if (type === 'consumption' || type === 'low') {
    // Compare quantities only within the same unit of measure.
    const units = new Map();
    for (const r of records) {
      if (!units.has(r.unit)) units.set(r.unit, []);
      const value = type === 'low' ? Math.max(0, r.minStock - r.stock) : r.qty;
      units.get(r.unit).push({label:r.name, value});
    }
    for (const [unit, items] of units) {
      const title = type === 'low' ? 'Shortfall to minimum' : 'Ingredient consumption';
      charts.push({title: title + ' (' + unit + ')', items: items.sort((a,b) => b.value - a.value), unit});
    }
  }
  return charts.filter(c => c.items.length);
}
