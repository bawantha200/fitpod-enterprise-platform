import { useMemo } from 'react';
import useInventory from './useInventory';
import { useProfitAnalysis } from './useProfitAnalysis';
import { daysUntil, dayOffset, fmtDateFull, fmtNum, stockState } from '../models/inventoryHelpers';

export const REPORT_TYPES = [
  { key: 'stock', label: 'Stock summary', dated: false },
  { key: 'purchases', label: 'Purchases', dated: true },
  { key: 'wastage', label: 'Wastage', dated: true },
  { key: 'movements', label: 'Stock movements', dated: true },
  { key: 'profit', label: 'Profit by item', dated: true },
];

const STATE_LABEL = { out: 'Out of stock', low: 'Low', ok: 'In stock' };

// Builds columns + rows for the selected report. Rows are plain strings so the
// on-screen table and the CSV export always match.
export default function useReports(type, days) {
  const inv = useInventory();
  const profit = useProfitAnalysis(days);
  const { materials, purchases, wastage, movements } = inv;

  return useMemo(() => {
    const from = dayOffset(-(days - 1));
    const name = (id) => materials.find((m) => m.id === id)?.name ?? 'Unknown';
    const unit = (id) => materials.find((m) => m.id === id)?.unit ?? '';

    if (type === 'stock') {
      const rows = materials.filter((m) => m.active).map((m) => ({
        code: m.code, name: m.name, category: m.category,
        stock: `${fmtNum(m.stock)} ${m.unit}`, min: `${fmtNum(m.minStock)} ${m.unit}`,
        value: Math.round(m.stock * m.unitCost), status: STATE_LABEL[stockState(m)],
        expiry: m.expiry ? `${fmtDateFull(m.expiry)} (${daysUntil(m.expiry)}d)` : '—',
      }));
      return {
        columns: [
          { key: 'code', header: 'Code' }, { key: 'name', header: 'Material' }, { key: 'category', header: 'Category' },
          { key: 'stock', header: 'In stock' }, { key: 'min', header: 'Minimum' }, { key: 'value', header: 'Stock value (LKR)' },
          { key: 'status', header: 'Status' }, { key: 'expiry', header: 'Expiry' },
        ],
        rows, total: { label: 'Total stock value', value: rows.reduce((s, r) => s + r.value, 0) },
      };
    }
    if (type === 'purchases') {
      const rows = purchases.filter((p) => p.date >= from).map((p) => ({
        ref: p.id, date: fmtDateFull(p.date), supplier: p.supplier, invoice: p.invoice || '—',
        items: p.lines.map((l) => name(l.materialId)).join(', '), total: Math.round(p.total),
      }));
      return {
        columns: [
          { key: 'ref', header: 'Reference' }, { key: 'date', header: 'Date' }, { key: 'supplier', header: 'Supplier' },
          { key: 'invoice', header: 'Invoice' }, { key: 'items', header: 'Items' }, { key: 'total', header: 'Total (LKR)' },
        ],
        rows, total: { label: 'Total purchased', value: rows.reduce((s, r) => s + r.total, 0) },
      };
    }
    if (type === 'wastage') {
      const rows = wastage.filter((w) => w.date >= from).map((w) => ({
        id: w.id, date: fmtDateFull(w.date), material: name(w.materialId), qty: `${fmtNum(w.qty)} ${unit(w.materialId)}`,
        reason: w.reason, note: w.note || '—', cost: Math.round(w.cost),
      }));
      return {
        columns: [
          { key: 'id', header: 'Reference' }, { key: 'date', header: 'Date' }, { key: 'material', header: 'Material' },
          { key: 'qty', header: 'Quantity' }, { key: 'reason', header: 'Reason' }, { key: 'note', header: 'Note' }, { key: 'cost', header: 'Cost (LKR)' },
        ],
        rows, total: { label: 'Total wastage cost', value: rows.reduce((s, r) => s + r.cost, 0) },
      };
    }
    if (type === 'movements') {
      const rows = movements.filter((m) => m.date >= from).map((m) => ({
        id: m.id, when: `${fmtDateFull(m.date)} ${m.time}`, material: name(m.materialId), type: m.type,
        change: `${m.qty > 0 ? '+' : ''}${fmtNum(m.qty)} ${unit(m.materialId)}`, ref: m.ref, by: m.by,
      }));
      return {
        columns: [
          { key: 'when', header: 'Date & time' }, { key: 'material', header: 'Material' }, { key: 'type', header: 'Type' },
          { key: 'change', header: 'Change' }, { key: 'ref', header: 'Reference' }, { key: 'by', header: 'By' },
        ],
        rows, total: null,
      };
    }
    const rows = profit.items.map((i) => ({
      name: i.name, category: i.category, units: i.units, revenue: Math.round(i.revenue),
      cogs: Math.round(i.cogs), profit: Math.round(i.profit), margin: `${i.margin.toFixed(1)}%`,
    }));
    return {
      columns: [
        { key: 'name', header: 'Menu item' }, { key: 'category', header: 'Category' }, { key: 'units', header: 'Units sold' },
        { key: 'revenue', header: 'Revenue (LKR)' }, { key: 'cogs', header: 'Ingredient cost (LKR)' },
        { key: 'profit', header: 'Gross profit (LKR)' }, { key: 'margin', header: 'Margin' },
      ],
      rows, total: { label: 'Total gross profit', value: Math.round(profit.gross) },
    };
  }, [type, days, materials, purchases, wastage, movements, profit]);
}
