import { activityCharts } from '../models/reportCharts';
import { useMemo } from 'react';
import useInventory from './useInventory';
import { fmtDateFull, fmtNum, stockState } from '../models/inventoryHelpers';

export const REPORT_TYPES = [
  { key: 'stock', label: 'Stock summary', dated: false },
  { key: 'purchases', label: 'Purchases', dated: true },
  { key: 'wastage', label: 'Wastage', dated: true },
  { key: 'movements', label: 'Stock movements', dated: true },
  { key: 'consumption', label: 'Ingredient consumption', dated: true },
  { key: 'low', label: 'Low stock', dated: false },
];

const STATE_LABEL = { out: 'Out of stock', low: 'Low', ok: 'In stock' };

// Builds columns + rows for the selected report. Rows are plain strings so the
// on-screen table and the CSV export always match.
export default function useReports(type, from, to, materialId) {
  const inv = useInventory();
  const { materials, purchases, wastage, movements } = inv;

  return useMemo(() => {
    const matches = id => !materialId || id === materialId;
    const included = row => row.date >= from && row.date <= to;
    const name = (id) => materials.find((m) => m.id === id)?.name ?? 'Unknown';
    const unit = (id) => materials.find((m) => m.id === id)?.unit ?? '';

    if (type === 'stock' || type === 'low') {
      const filtered = materials.filter((m) => m.active && matches(m.id) && (type !== 'low' || stockState(m) !== 'ok'));
      const rows = filtered.map((m) => ({
        code: m.code, name: m.name, category: m.category,
        stock: `${fmtNum(m.stock)} ${m.unit}`, min: `${fmtNum(m.minStock)} ${m.unit}`,
        value: Math.round(m.stock * m.unitCost), status: STATE_LABEL[stockState(m)],
      }));
      return {
        charts: activityCharts(type, filtered),
        columns: [
          { key: 'code', header: 'Code' }, { key: 'name', header: 'Material' }, { key: 'category', header: 'Category' },
          { key: 'stock', header: 'In stock' }, { key: 'min', header: 'Minimum' }, { key: 'value', header: 'Stock value (LKR)' },
          { key: 'status', header: 'Status' },
        ],
        rows, total: { label: 'Total stock value', value: rows.reduce((s, r) => s + r.value, 0) },
      };
    }
    if (type === 'purchases') {
      const filtered = purchases.filter((p) => included(p) && p.lines.some(l => matches(l.materialId)));
      const rows = filtered.map((p) => ({
        ref: p.id, date: fmtDateFull(p.date), supplier: p.supplier, invoice: p.invoice || '—',
        items: p.lines.map((l) => name(l.materialId)).join(', '), total: Math.round(p.total),
      }));
      return {
        charts: activityCharts(type, filtered),
        columns: [
          { key: 'ref', header: 'Reference' }, { key: 'date', header: 'Date' }, { key: 'supplier', header: 'Supplier' },
          { key: 'invoice', header: 'Invoice' }, { key: 'items', header: 'Items' }, { key: 'total', header: 'Total (LKR)' },
        ],
        rows, total: { label: 'Total purchased', value: rows.reduce((s, r) => s + r.total, 0) },
      };
    }
    if (type === 'wastage') {
      const filtered = wastage.filter((w) => included(w) && matches(w.materialId));
      const rows = filtered.map((w) => ({
        id: w.id, date: fmtDateFull(w.date), material: name(w.materialId), qty: `${fmtNum(w.qty)} ${unit(w.materialId)}`,
        reason: w.reason, note: w.note || '—', cost: Math.round(w.cost),
      }));
      return {
        charts: activityCharts(type, filtered.map(w => ({...w, material:name(w.materialId)}))),
        columns: [
          { key: 'id', header: 'Reference' }, { key: 'date', header: 'Date' }, { key: 'material', header: 'Material' },
          { key: 'qty', header: 'Quantity' }, { key: 'reason', header: 'Reason' }, { key: 'note', header: 'Note' }, { key: 'cost', header: 'Cost (LKR)' },
        ],
        rows, total: { label: 'Total wastage cost', value: rows.reduce((s, r) => s + r.cost, 0) },
      };
    }
    if (type === 'movements') {
      const filtered = movements.filter((m) => included(m) && matches(m.materialId));
      const rows = filtered.map((m) => ({
        id: m.id, when: `${fmtDateFull(m.date)} ${m.time}`, material: name(m.materialId), type: m.type,
        change: `${m.qty > 0 ? '+' : ''}${fmtNum(m.qty)} ${unit(m.materialId)}`, ref: m.ref, by: m.by,
      }));
      return {
        charts: activityCharts(type, filtered),
        columns: [
          { key: 'when', header: 'Date & time' }, { key: 'material', header: 'Material' }, { key: 'type', header: 'Type' },
          { key: 'change', header: 'Change' }, { key: 'ref', header: 'Reference' }, { key: 'by', header: 'By' },
        ],
        rows, total: null,
      };
    }
    const totals = new Map();
    for (const movement of movements) {
      if (movement.type !== 'order' || !included(movement) || !matches(movement.materialId) || movement.qty >= 0) continue;
      const id = movement.materialId;
      totals.set(id, (totals.get(id) || 0) - movement.qty);
    }
    const ingredients = Array.from(totals, ([id,qty]) => ({name:name(id), qty, unit:unit(id)}));
    return {
      charts: activityCharts(type, ingredients),
      columns: [{key:'material', header:'Ingredient'}, {key:'qty', header:'Consumed'}, {key:'unit', header:'Unit'}],
      rows: ingredients.map(r => ({material:r.name, qty:fmtNum(r.qty), unit:r.unit})),
      total: null,
    };
  }, [type, from, to, materialId, materials, purchases, wastage, movements]);
}
