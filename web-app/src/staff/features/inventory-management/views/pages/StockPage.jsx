import useInventorySave from '../../viewmodels/useInventorySave';
import { loadCafeOrders } from '../../viewmodels/loadCafeOrders.js';
import { useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { SlidersHorizontal } from 'lucide-react';
import useInventory from '../../viewmodels/useInventory';
import { ADJUST_REASONS } from '../../config/moduleConfig';
import { fmtDate, fmtNum, stockState } from '../../models/inventoryHelpers';
import { Badge, Button, Card, Field, Modal, PageHeader, SearchBox, Segmented, StockBar, Table, inputCls, StockBadge } from '../components/ui';

const typeTone = { usage: 'amber', purchase: 'green', order: 'grey', wastage: 'red', adjustment: 'amber' };
const typeLabel = { usage: 'Recipe usage', purchase: 'Purchase', order: 'Cafe order', wastage: 'Wastage', adjustment: 'Adjustment' };

function AdjustForm({ material: m, onClose }) {
  const { actions, available, allowAdjustment, refreshAdjustmentAccess } = useInventory();
  const [retry, setRetry] = useState(0);
  const [access, setAccess] = useState(refreshAdjustmentAccess ? 'checking' : 'ready');
  useEffect(() => {
    if (!refreshAdjustmentAccess) return;
    const controller = new AbortController();
    refreshAdjustmentAccess(controller.signal).then(() => {
      if (!controller.signal.aborted) setAccess('ready');
    }).catch(() => {
      if (!controller.signal.aborted) setAccess('failed');
    });
    return () => controller.abort();
  }, [refreshAdjustmentAccess, retry]);
  const canSave = available && access === 'ready' && allowAdjustment;
  const [requestId] = useState(() => crypto.randomUUID());
  const { saving, failure, submit, dismiss } = useInventorySave(onClose,
    'Stock changed or this adjustment was already saved. Refresh before trying again.');
  const [mode, setMode] = useState('increase');
  const [qty, setQty] = useState('');
  const [reason, setReason] = useState(ADJUST_REASONS[0]);
  const [note, setNote] = useState('');
  const [tried, setTried] = useState(false);
  const q = Number(qty);
  const next = mode === 'increase' ? m.stock + q : mode === 'decrease' ? m.stock - q : q;
  const err = !/^\d{1,9}(?:\.\d{1,3})?$/.test(qty) || (mode !== 'set' && q === 0)
    ? 'Enter a quantity with up to three decimal places'
    : mode === 'set' && q === m.stock ? 'Count already matches stock'
    : next < 0 ? 'Not enough stock' : next > 999999999.999 ? 'Quantity too large' : '';
  const save = () => {
    setTried(true);
    if (err || saving || !canSave) return;
    submit(() => actions.adjustStock({ materialId:m.id, mode, qty, reason, note, requestId, expectedStock:m.stock }));
  };
  return (
    <Modal size="sm" title={`Adjust ${m.name}`} subtitle={`Currently ${fmtNum(m.stock)} ${m.unit}`} onClose={dismiss}
      footer={<><Button disabled={saving} onClick={dismiss}>Cancel</Button><Button variant="primary" disabled={saving || !canSave} onClick={save}>Save adjustment</Button></>}>
      {refreshAdjustmentAccess && access !== 'checking' && !canSave &&
        <Button onClick={() => { setAccess('checking'); setRetry(n=>n+1); }}>Recheck permission</Button>}
      <fieldset disabled={saving} className="space-y-4">
        {access === 'checking' && <p role="status">Checking stock adjustment access...</p>}
        {access === 'failed' && <p role="alert">Could not verify your Staff session. Refresh the page and try again.</p>}
        {access === 'ready' && !allowAdjustment && <p role="status">Preview only. Ask your administrator for stock adjustment permission before saving.</p>}
        {failure && <p role="alert">{failure}</p>}
        <Segmented label="Adjustment type" value={mode} onChange={setMode} options={[{ value: 'increase', label: 'Add' }, { value: 'decrease', label: 'Remove' }, { value: 'set', label: 'Set count' }]} />
        <Field label={`${mode === 'set' ? 'Counted quantity' : 'Quantity'} (${m.unit})`} error={tried ? err : ''}>
          <input type="number" min="0" step="any" className={inputCls} value={qty} onChange={(e) => setQty(e.target.value)} autoFocus />
        </Field>
        <Field label="Reason"><select className={inputCls} value={reason} onChange={(e) => setReason(e.target.value)}>{ADJUST_REASONS.map((r) => <option key={r}>{r}</option>)}</select></Field>
        <Field label="Note" hint="Optional"><input className={inputCls} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
        {qty !== '' && !err && <p className="text-xs text-adm-muted">New stock level: <b className="text-white">{fmtNum(next, 3)} {m.unit}</b></p>}
      </fieldset>
    </Modal>
  );
}

function CafeOrders() {
  const [channel, setChannel] = useState('all');
  const [orders, setOrders] = useState(null);
  const [failed, setFailed] = useState(false);
  const [revision, setRevision] = useState(0);
  const [query, setQuery] = useState('');
  useEffect(() => {
    const controller = new AbortController();
    loadCafeOrders(controller.signal).then(rows => {
      if (!controller.signal.aborted) setOrders(rows);
    }).catch(() => {
      if (!controller.signal.aborted) setFailed(true);
    });
    return () => controller.abort();
  }, [revision]);
  const refresh = () => { setOrders(null); setFailed(false); setRevision(n => n + 1); };
  const source = o => o.source === 'walk_in' ? 'Walk-in' : 'Mobile';
  const items = o => o.items.map(i => i.quantity + ' × ' + i.name).join(', ');
  const rows = orders?.filter(o => channel === 'all' || o.source === channel).filter(o => ['#' + o.orderNumber, source(o), items(o), o.status]
    .join(' ').toLowerCase().includes(query.trim().toLowerCase()));
  return <Card flush className="overflow-hidden">
    <div className="flex flex-wrap gap-2 px-4 pb-3">
      <SearchBox className="min-w-[200px] flex-1" value={query} onChange={setQuery} placeholder="Search by order, item, source or status" />
      <select aria-label="Order source" className={inputCls + ' w-auto'} value={channel} onChange={e => setChannel(e.target.value)}>
        <option value="mobile">Customer orders (mobile)</option>
        <option value="walk_in">Walk-in orders</option>
        <option value="all">All orders</option>
      </select>
      <Button disabled={!failed && !orders} onClick={refresh}>{failed ? 'Retry' : 'Refresh'}</Button>
    </div>
    {failed ? <p className="p-4" role="alert">Could not load Café orders.</p>
      : !rows ? <p className="p-4" role="status">Loading Café orders...</p>
      : <Table rows={rows} empty={query.trim() ? 'No matching completed orders.' : 'No completed orders for this source.'} columns={[
        { key:'date', header:'Completed at', render:o => !o.completedAt ? 'Unavailable' : new Date(o.completedAt).toLocaleString('en-GB', { timeZone:'Asia/Colombo', dateStyle:'medium', timeStyle:'short' }) },
        { key:'order', header:'Order', render:o => '#' + o.orderNumber },
        { key:'items', header:'Items ordered', render:items },
        { key:'source', header:'Source', render:source },
        { key:'status', header:'Status', render:o => <Badge tone={o.status === 'completed' ? 'green' : 'grey'}>{o.status}</Badge> },
      ]} />}
  </Card>;
}

export default function StockPage() {
  const loc = useLocation();
  const { activeMaterials, materials, movements, available, allowCafeOrders } = useInventory();
  const [tab, setTab] = useState(loc.state?.tab ?? 'levels');
  const [q, setQ] = useState('');
  const [status, setStatus] = useState('all');
  const [type, setType] = useState('all');
  const [adjust, setAdjust] = useState(null);
  const [limit, setLimit] = useState(30);
  const nameOf = (id) => materials.find((m) => m.id === id);

  const levels = activeMaterials.filter((m) => m.name.toLowerCase().includes(q.toLowerCase()) && (status === 'all' || stockState(m) === status));
  const moves = movements.filter((m) => (type === 'all' || m.type === type) && [nameOf(m.materialId)?.name, m.ref, m.by].join(' ').toLowerCase().includes(q.toLowerCase()));

  return (
    <div>
      <PageHeader eyebrow="Inventory" title="Stock & movements" subtitle="Review stock levels, deliveries, wastage and completed Café orders." />
      <div className="mb-4"><Segmented label="Stock views" value={tab} onChange={setTab} options={[{ value: 'levels', label: 'Current stock' }, { value: 'movements', label: 'Movement history' }, ...(allowCafeOrders ? [{ value: 'orders', label: 'Café orders' }] : [])]} /></div>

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
              { key: 'a', header: '', align: 'right', render: (m) => <Button size="sm" disabled={!available} icon={SlidersHorizontal} onClick={() => setAdjust(m)}>Adjust</Button> },
            ]}
          />
        </Card>
      )}

      {tab === 'orders' && allowCafeOrders && <CafeOrders />}

      {tab === 'movements' && (
        <Card flush className="overflow-hidden">
          <div className="flex flex-wrap gap-2 px-4 pb-3">
            <SearchBox className="min-w-[200px] flex-1" value={q} onChange={setQ} placeholder="Search by material, reference or staff" />
            <select aria-label="Movement type"  className={`${inputCls} w-auto`} value={type} onChange={(e) => { setType(e.target.value); setLimit(30); }}>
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
              { key: 'note', header: 'Details', render: (m) => <span className="text-adm-muted">{m.type === 'adjustment' ? [m.detail,m.note].filter(Boolean).join(' - ') : m.note}</span> },
              { key: 'by', header: 'By', render: (m) => <span className="text-adm-muted">{m.by}</span> },
            ]}
          />
          {moves.length > limit && <div className="border-t border-adm-line p-3 text-center"><Button size="sm" onClick={() => setLimit(limit + 30)}>Show more ({moves.length - limit} left)</Button></div>}
        </Card>
      )}


      {adjust && <AdjustForm material={adjust} onClose={() => setAdjust(null)} />}
    </div>
  );
}
