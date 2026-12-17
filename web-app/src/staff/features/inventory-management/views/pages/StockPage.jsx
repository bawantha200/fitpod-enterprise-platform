import { useState } from 'react';
import { useLocation } from 'react-router-dom';
import { SlidersHorizontal } from 'lucide-react';
import useInventory from '../../viewmodels/useInventory';
import { ADJUST_REASONS } from '../../config/moduleConfig';
import { fmtDate, fmtNum, stockState } from '../../models/inventoryHelpers';
import { Badge, Button, Callout, Card, Field, Modal, PageHeader, SearchBox, Segmented, StockBar, Table, inputCls, StockBadge } from '../components/ui';

const typeTone = { purchase: 'green', order: 'grey', wastage: 'red', adjustment: 'amber' };
const typeLabel = { purchase: 'Purchase', order: 'Cafe order', wastage: 'Wastage', adjustment: 'Adjustment' };

function AdjustForm({ material: m, onClose }) {
  const { actions, available } = useInventory();
  const [mode, setMode] = useState('increase');
  const [qty, setQty] = useState('');
  const [reason, setReason] = useState(ADJUST_REASONS[0]);
  const [note, setNote] = useState('');
  const [tried, setTried] = useState(false);
  const q = Number(qty);
  const next = mode === 'increase' ? m.stock + q : mode === 'decrease' ? m.stock - q : q;
  const err = qty === '' || q < 0 || (mode !== 'set' && q === 0) ? 'Enter a quantity' : mode === 'decrease' && q > m.stock ? `Only ${fmtNum(m.stock)} ${m.unit} in stock` : '';
  const save = () => { setTried(true); if (err) return; actions.adjustStock({ materialId: m.id, mode, qty, reason, note }); onClose(); };
  return (
    <Modal size="sm" title={`Adjust ${m.name}`} subtitle={`Currently ${fmtNum(m.stock)} ${m.unit}`} onClose={onClose}
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" disabled={!available} onClick={save}>Save adjustment</Button></>}>
      <div className="space-y-4">
        <Segmented label="Adjustment type" value={mode} onChange={setMode} options={[{ value: 'increase', label: 'Add' }, { value: 'decrease', label: 'Remove' }, { value: 'set', label: 'Set count' }]} />
        <Field label={`${mode === 'set' ? 'Counted quantity' : 'Quantity'} (${m.unit})`} error={tried ? err : ''}>
          <input type="number" min="0" step="any" className={inputCls} value={qty} onChange={(e) => setQty(e.target.value)} autoFocus />
        </Field>
        <Field label="Reason"><select className={inputCls} value={reason} onChange={(e) => setReason(e.target.value)}>{ADJUST_REASONS.map((r) => <option key={r}>{r}</option>)}</select></Field>
        <Field label="Note" hint="Optional"><input className={inputCls} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
        {qty !== '' && !err && <p className="text-xs text-adm-muted">New stock level: <b className="text-white">{fmtNum(next)} {m.unit}</b></p>}
      </div>
    </Modal>
  );
}

function OrderDeduction() {
  const { menuItems, recipes, materials, processedOrders, actions, available } = useInventory();
  const withRecipe = menuItems.filter((i) => recipes[i.id]);
  const [itemId, setItemId] = useState(withRecipe[0]?.id ?? '');
  const [servings, setServings] = useState('1');
  const [ref, setRef] = useState('');
  const [result, setResult] = useState(null);
  const n = Math.max(0, Number(servings) || 0);

  const run = () => {
    if (!ref.trim() || n < 1) return setResult({ ok: false, message: 'Enter an order reference and at least 1 serving.' });
    const r = actions.processOrder({ orderRef: ref, itemId, servings: n });
    setResult(r);
    if (r.ok) setRef(`CF-${Number(ref.replace(/\D/g, '')) + 1}`);
  };

  return (
    <div className="grid gap-4 lg:grid-cols-5">
      <Card className="lg:col-span-2" title="Process an order" subtitle="Review ingredients for a Café order before deducting stock.">
        <div className="space-y-3">
          <Field label="Order reference" hint="Each reference can be deducted only once"><input className={inputCls} value={ref} onChange={(e) => setRef(e.target.value)} /></Field>
          <Field label="Menu item"><select className={inputCls} value={itemId} onChange={(e) => { setItemId(e.target.value); setResult(null); }}>{withRecipe.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}</select></Field>
          <Field label="Servings"><input type="number" min="1" className={inputCls} value={servings} onChange={(e) => setServings(e.target.value)} /></Field>
          <Button variant="primary" className="w-full" disabled={!available || !itemId} onClick={run}>Deduct ingredients</Button>
          {result && <Callout tone={result.ok ? 'green' : 'red'} title={result.ok ? 'Stock deducted' : 'Not processed'}>{result.message}</Callout>}
          <p className="text-[11px] text-adm-muted">Processed so far: {processedOrders.slice(-6).join(', ')}</p>
        </div>
      </Card>
      <Card className="lg:col-span-3" title="Ingredients to deduct" subtitle={menuItems.find(item => item.id === itemId)?.name ?? "Select a menu item with a recipe."} flush>
        <Table
          rowKey="materialId"
          rows={recipes[itemId] ?? []} empty="No recipe available."
          columns={[
            { key: 'n', header: 'Ingredient', render: (r) => materials.find((m) => m.id === r.materialId).name },
            { key: 'd', header: 'Deduct', align: 'right', render: (r) => `${fmtNum(r.qty * n)} ${materials.find((m) => m.id === r.materialId).unit}` },
            { key: 'h', header: 'In stock', align: 'right', render: (r) => `${fmtNum(materials.find((m) => m.id === r.materialId).stock)} ${materials.find((m) => m.id === r.materialId).unit}` },
            { key: 's', header: '', render: (r) => (materials.find((m) => m.id === r.materialId).stock < r.qty * n ? <Badge tone="red">Short</Badge> : <Badge tone="green">OK</Badge>) },
          ]}
        />
      </Card>
    </div>
  );
}

export default function StockPage() {
  const loc = useLocation();
  const { activeMaterials, materials, movements, available } = useInventory();
  const [tab, setTab] = useState(loc.state?.tab ?? 'levels');
  const [q, setQ] = useState('');
  const [status, setStatus] = useState('all');
  const [type, setType] = useState('all');
  const [adjust, setAdjust] = useState(null);
  const [limit, setLimit] = useState(30);
  const nameOf = (id) => materials.find((m) => m.id === id);

  const levels = activeMaterials.filter((m) => m.name.toLowerCase().includes(q.toLowerCase()) && (status === 'all' || stockState(m) === status));
  const moves = movements.filter((m) => (type === 'all' || m.type === type) && (nameOf(m.materialId)?.name ?? '').toLowerCase().includes(q.toLowerCase()));

  return (
    <div>
      <PageHeader eyebrow="Inventory" title="Stock & movements" subtitle="Current levels, every change to them, and manual adjustments." />
      <div className="mb-4"><Segmented label="Stock views" value={tab} onChange={setTab} options={[{ value: 'levels', label: 'Current stock' }, { value: 'movements', label: 'Movement history' }, { value: 'orders', label: 'Order deduction' }]} /></div>

      {tab === 'levels' && (
        <Card flush className="overflow-hidden">
          <div className="flex flex-wrap gap-2 px-4 pb-3">
            <SearchBox className="min-w-[200px] flex-1" value={q} onChange={setQ} placeholder="Search materials" />
            <select aria-label="Status" className={`${inputCls} w-auto`} value={status} onChange={(e) => setStatus(e.target.value)}>
              <option value="all">All statuses</option><option value="ok">In stock</option><option value="low">Low stock</option><option value="out">Out of stock</option>
            </select>
          </div>
          <Table
            rows={levels} empty={available ? 'No materials match.' : 'Stock levels are unavailable.'}
            columns={[
              { key: 'n', header: 'Material', render: (m) => <div><p className="font-semibold">{m.name}</p><p className="text-[11px] text-adm-muted">{m.code}</p></div> },
              { key: 's', header: 'In stock', render: (m) => <div className="space-y-1.5"><span className="tabular-nums">{fmtNum(m.stock)} {m.unit}</span><StockBar stock={m.stock} min={m.minStock} /></div> },
              { key: 'm', header: 'Minimum', render: (m) => <span className="text-adm-muted tabular-nums">{fmtNum(m.minStock)} {m.unit}</span> },
              { key: 'st', header: 'Status', render: (m) => <StockBadge state={stockState(m)} /> },
              { key: 'a', header: '', align: 'right', render: (m) => <Button size="sm" icon={SlidersHorizontal} onClick={() => setAdjust(m)}>Adjust</Button> },
            ]}
          />
        </Card>
      )}

      {tab === 'movements' && (
        <Card flush className="overflow-hidden">
          <div className="flex flex-wrap gap-2 px-4 pb-3">
            <SearchBox className="min-w-[200px] flex-1" value={q} onChange={setQ} placeholder="Search by material" />
            <select aria-label="Movement type" className={`${inputCls} w-auto`} value={type} onChange={(e) => { setType(e.target.value); setLimit(30); }}>
              <option value="all">All types</option>{Object.entries(typeLabel).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </div>
          <Table
            rows={moves.slice(0, limit)} empty={available ? 'No movements match.' : 'Movement history is unavailable.'}
            columns={[
              { key: 'w', header: 'Date & time', render: (m) => <span className="text-adm-muted">{fmtDate(m.date)} · {m.time}</span> },
              { key: 'n', header: 'Material', render: (m) => nameOf(m.materialId)?.name },
              { key: 't', header: 'Type', render: (m) => <Badge tone={typeTone[m.type]}>{typeLabel[m.type]}</Badge> },
              { key: 'c', header: 'Change', align: 'right', render: (m) => <span className={m.qty > 0 ? 'text-adm-green' : ''}>{m.qty > 0 ? '+' : ''}{fmtNum(m.qty)} {nameOf(m.materialId)?.unit}</span> },
              { key: 'r', header: 'Reference', render: (m) => m.ref },
              { key: 'note', header: 'Details', render: (m) => <span className="text-adm-muted">{m.note}</span> },
              { key: 'by', header: 'By', render: (m) => <span className="text-adm-muted">{m.by}</span> },
            ]}
          />
          {moves.length > limit && <div className="border-t border-adm-line p-3 text-center"><Button size="sm" onClick={() => setLimit(limit + 30)}>Show more ({moves.length - limit} left)</Button></div>}
        </Card>
      )}

      {tab === 'orders' && <OrderDeduction />}
      {adjust && <AdjustForm material={adjust} onClose={() => setAdjust(null)} />}
    </div>
  );
}
