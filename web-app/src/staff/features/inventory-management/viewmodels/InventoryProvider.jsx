import { useMemo, useRef, useState } from 'react';
import InventoryContext from './InventoryContext';
import { saveLocalInventory } from '../models/localInventory';
import { TODAY_ISO, expiryState, nowTime, stockState, sum } from '../models/inventoryHelpers';

const rid = (p) => `${p}-${Math.random().toString(36).slice(2, 8)}`;

export default function InventoryProvider({ children, initial, storageKey, actor, can, sales = [] }) {
  const [db, updateDb] = useState(initial);
  const { menuItems } = db;
  const [storageError, setStorageError] = useState('');
  const setDb = change => {
    const next = change(db);
    if (storageKey) {
      try {
        saveLocalInventory(storageKey, next);
      } catch {
        setStorageError('Changes could not be saved. Check browser storage and reload before continuing.');
        return false;
      }
    }
    updateDb(next);
    return true;
  };
  const [toast, setToast] = useState(null);
  const timer = useRef(null);

  const notify = (message, tone = 'good') => {
    setToast({ message, tone });
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setToast(null), 3400);
  };

  const mv = (materialId, type, qty, ref, note) => ({
    id: rid('MV'), date: TODAY_ISO, time: nowTime(), materialId, type, qty, ref, note, by: actor,
  });

  const byId = (id) => db.materials.find((m) => m.id === id);

  // ---------- raw materials ----------
  const addMaterial = (d) => {
    const id = rid('m');
    const code = `RM-${String(db.materials.length + 1).padStart(3, '0')}`;
    const stock = Number(d.stock) || 0;
    const m = {
      id, code, name: d.name.trim(), category: d.category, unit: d.unit, stock,
      minStock: Number(d.minStock), unitCost: Number(d.unitCost), supplier: d.supplier.trim(),
      expiry: d.expiry || null, active: true,
    };
    setDb((p) => ({
      ...p,
      materials: [...p.materials, m],
      movements: stock > 0 ? [mv(id, 'adjustment', stock, code, 'Opening stock'), ...p.movements] : p.movements,
    }));
    notify(`${m.name} added to raw materials`);
  };

  const updateMaterial = (id, d) => {
    setDb((p) => ({
      ...p,
      materials: p.materials.map((m) =>
        m.id === id
          ? { ...m, name: d.name.trim(), category: d.category, unit: d.unit, minStock: Number(d.minStock), unitCost: Number(d.unitCost), supplier: d.supplier.trim(), expiry: d.expiry || null }
          : m
      ),
    }));
    notify('Raw material updated');
  };

  const toggleMaterial = (id) => {
    const m = byId(id);
    setDb((p) => ({ ...p, materials: p.materials.map((x) => (x.id === id ? { ...x, active: !x.active } : x)) }));
    notify(`${m.name} ${m.active ? 'deactivated' : 'reactivated'}`, m.active ? 'warn' : 'good');
  };

  const addCategory = (name) => {
    setDb((p) => ({ ...p, categories: [...p.categories, name.trim()] }));
    notify(`Category "${name.trim()}" added`);
  };
  const addUnit = (name) => {
    setDb((p) => ({ ...p, units: [...p.units, name.trim()] }));
    notify(`Unit "${name.trim()}" added`);
  };

  // ---------- recipes ----------
  const saveRecipe = (itemId, ingredients, name) => {
    const id = itemId || rid('recipe');
    const updating = Boolean(db.recipes[id]);
    if (!can(updating ? 'recipes.update' : 'recipes.create')) throw new Error('Access denied');
    const item = { id, name: name.trim(), categoryName: 'Local recipe', local: true };
    const nextMenu = itemId
      ? menuItems.map(entry => entry.id === id && entry.local ? item : entry)
      : [...menuItems, item];
    const lines = ingredients.map(line => ({ materialId: line.materialId, qty: Number(line.qty) }));
    if (!setDb(prev => ({ ...prev, menuItems: nextMenu, recipes: { ...prev.recipes, [id]: lines } }))) {
      throw new Error('Storage unavailable');
    }
    notify(updating ? 'Recipe updated' : 'Recipe added');
    return id;
  };
  const removeRecipe = (itemId) => {
    if (!can('recipes.update')) return;
    setDb((p) => {
      const recipes = { ...p.recipes };
      delete recipes[itemId];
      return { ...p, recipes, menuItems: p.menuItems.filter(m => m.id !== itemId || !m.local) };
    });
    notify('Recipe removed', 'warn');
  };

  // ---------- purchases ----------
  const recordPurchase = ({ date, supplier, invoice, lines }) => {
    const ls = lines.map((l) => ({ materialId: l.materialId, qty: Number(l.qty), unitCost: Number(l.unitCost), expiry: l.expiry || '' }));
    const ref = `PUR-${1001 + db.purchases.length}`;
    const total = sum(ls, (l) => l.qty * l.unitCost);
    setDb((p) => {
      const materials = p.materials.map((m) => {
        const mine = ls.filter((l) => l.materialId === m.id);
        if (!mine.length) return m;
        let { stock, unitCost, expiry } = m;
        mine.forEach((l) => {
          const next = stock + l.qty;
          unitCost = next > 0 ? (Math.max(stock, 0) * unitCost + l.qty * l.unitCost) / (Math.max(stock, 0) + l.qty) : l.unitCost;
          if (l.expiry) expiry = stock > 0 && expiry && expiry < l.expiry ? expiry : l.expiry;
          stock = next;
        });
        return { ...m, stock, unitCost: Math.round(unitCost * 100) / 100, expiry, supplier: supplier || m.supplier };
      });
      return {
        ...p,
        materials,
        purchases: [{ id: ref, date, supplier, invoice, lines: ls, total, by: actor }, ...p.purchases],
        movements: [...ls.map((l) => ({ ...mv(l.materialId, 'purchase', l.qty, ref, supplier), date })), ...p.movements],
      };
    });
    notify(`${ref} recorded · stock updated`);
  };

  // ---------- adjustments / wastage ----------
  const adjustStock = ({ materialId, mode, qty, reason, note }) => {
    const m = byId(materialId);
    const q = Number(qty);
    const delta = mode === 'increase' ? q : mode === 'decrease' ? -q : q - m.stock;
    setDb((p) => ({
      ...p,
      materials: p.materials.map((x) => (x.id === materialId ? { ...x, stock: Math.max(0, x.stock + delta) } : x)),
      movements: [mv(materialId, 'adjustment', delta, rid('ADJ').toUpperCase(), note ? `${reason} – ${note}` : reason), ...p.movements],
    }));
    notify(`${m.name} stock adjusted`);
  };

  const recordWastage = ({ materialId, qty, reason, note }) => {
    const m = byId(materialId);
    const q = Number(qty);
    const id = `W-${String(db.wastage.length + 1).padStart(3, '0')}`;
    setDb((p) => ({
      ...p,
      materials: p.materials.map((x) => (x.id === materialId ? { ...x, stock: Math.max(0, x.stock - q) } : x)),
      wastage: [{ id, date: TODAY_ISO, time: nowTime(), materialId, qty: q, reason, note, cost: q * m.unitCost, by: actor }, ...p.wastage],
      movements: [mv(materialId, 'wastage', -q, id, reason), ...p.movements],
    }));
    notify(`Wastage recorded · ${m.name} stock reduced`, 'warn');
  };

  // ---------- order-based deduction (normally triggered by Module 04) ----------
  const processOrder = ({ orderRef, itemId, servings }) => {
    const ref = orderRef.trim().toUpperCase();
    const item = menuItems.find((i) => i.id === itemId);
    const recipe = db.recipes[itemId];
    const n = Number(servings);
    if (db.processedOrders.includes(ref)) return { ok: false, message: `Order ${ref} was already deducted. Duplicate deduction blocked.` };
    if (!recipe?.length) return { ok: false, message: `${item.name} has no recipe, so nothing can be deducted.` };
    const short = recipe.filter((i) => byId(i.materialId).stock < i.qty * n).map((i) => byId(i.materialId).name);
    if (short.length) return { ok: false, message: `Not enough stock for ${short.join(', ')}. Nothing was deducted.` };
    setDb((p) => ({
      ...p,
      materials: p.materials.map((m) => {
        const ing = recipe.find((i) => i.materialId === m.id);
        return ing ? { ...m, stock: m.stock - ing.qty * n } : m;
      }),
      movements: [...recipe.map((i) => mv(i.materialId, 'order', -i.qty * n, ref, `${n} × ${item.name}`)), ...p.movements],
      processedOrders: [...p.processedOrders, ref],
    }));
    return { ok: true, message: `Order ${ref} processed. Ingredients for ${n} × ${item.name} deducted from stock.` };
  };

  // ---------- thresholds / alerts ----------
  const saveMinLevels = (levels) => {
    setDb((p) => ({ ...p, materials: p.materials.map((m) => (levels[m.id] !== undefined ? { ...m, minStock: Number(levels[m.id]) } : m)) }));
    notify('Minimum stock levels saved');
  };
  const setExpiryWarnDays = (d) => setDb((p) => ({ ...p, settings: { ...p.settings, expiryWarnDays: Number(d) } }));
  const acknowledge = (ids) => setDb((p) => ({ ...p, ackAlerts: [...new Set([...p.ackAlerts, ...ids])] }));

  // ---------- expenses ----------
  const addExpense = (e) => {
    setDb((p) => ({ ...p, expenses: [{ id: rid('E'), ...e, amount: Number(e.amount) }, ...p.expenses] }));
    notify('Expense added');
  };
  const removeExpense = (id) => {
    setDb((p) => ({ ...p, expenses: p.expenses.filter((e) => e.id !== id) }));
    notify('Expense removed', 'warn');
  };

  // ---------- derived data ----------
  const derived = useMemo(() => {
    const warn = db.settings.expiryWarnDays;
    const active = db.materials.filter((m) => m.active);
    const alerts = [];
    active.forEach((m) => {
      const s = stockState(m);
      if (s !== 'ok') alerts.push({ id: `stock-${m.id}-${s}`, kind: 'stock', state: s, material: m });
      const e = expiryState(m, warn);
      if (e === 'expired' || e === 'near') alerts.push({ id: `exp-${m.id}-${e}`, kind: 'expiry', state: e, material: m });
    });
    const withAck = alerts.map((a) => ({ ...a, acknowledged: db.ackAlerts.includes(a.id) }));
    return {
      activeMaterials: active,
      alerts: withAck,
      openAlertCount: withAck.filter((a) => !a.acknowledged).length,
      stockValue: sum(active, (m) => m.stock * m.unitCost),
    };
  }, [db]);

  const value = {
    ...db,
    ...derived,
    available: !storageError,
    can,
    allowMetadata: can('materials.create'),
    allowAdjustment: can('stock.adjust'),
    menuItems,
    sales,
    toast,
    notify,
    actions: {
      addMaterial, updateMaterial, toggleMaterial, addCategory, addUnit,
      saveRecipe, removeRecipe, recordPurchase, adjustStock, recordWastage,
      processOrder, saveMinLevels, setExpiryWarnDays, acknowledge, addExpense, removeExpense,
    },
  };

  return (
    <InventoryContext.Provider value={value}>
      {storageKey && <p className="mb-4 rounded-lg border border-adm-line bg-adm-card px-4 py-3 text-sm text-adm-muted">
        <strong className="text-adm-lime">Local inventory</strong> · Saved in this browser for your Staff account. Changes do not affect live Café orders.
      </p>}
      {storageError && <p role="alert" className="mb-4 text-adm-red">{storageError}</p>}
      {children}
      {storageKey && toast && !storageError && <div role="status" className="fixed bottom-4 right-4 z-50 rounded-xl border border-adm-line bg-adm-panel p-4 text-sm shadow-xl">{toast.message}</div>}
    </InventoryContext.Provider>
  );
}
