import { useState } from 'react';
import { useLocation } from 'react-router-dom';
import { Eye, Plus, Trash2 } from 'lucide-react';
import useInventorySave from '../../viewmodels/useInventorySave';
import RestockNotice from '../components/RestockNotice';
import useInventory from '../../viewmodels/useInventory';
import { TODAY_ISO, dayOffset, fmtDateFull, fmtLKR, fmtNum, sum } from '../../models/inventoryHelpers';
import { Badge, Button, Card, Field, IconButton, Modal, PageHeader, SearchBox, StatCard, Table, inputCls } from '../components/ui';

const blankLine = (m) => ({ materialId: m?.id ?? '', qty: '', unitCost: m ? String(m.unitCost) : '', expiry: '' });

function PurchaseForm({ presetMaterialId, onClose }) {
  const { activeMaterials, purchases, actions, available } = useInventory();
  const preset = activeMaterials.find((m) => m.id === presetMaterialId);
  const [head, setHead] = useState({ date: TODAY_ISO, supplier: preset?.supplier ?? '', invoice: '' });
  const [lines, setLines] = useState([
    preset ? { ...blankLine(preset), qty: String(Math.max(preset.minStock * 2 - preset.stock, 1)) } : blankLine(),
  ]);
  const [requestId] = useState(() => crypto.randomUUID());
  const { saving, failure, submit, dismiss } = useInventorySave(onClose,
    'Purchase conflict. Check the invoice and current inventory before retrying.');
  const [tried, setTried] = useState(false);

  const upd = (i, patch) => setLines(lines.map((l, idx) => (idx === i ? { ...l, ...patch } : l)));
  const pickMaterial = (i, id) => {
    const m = activeMaterials.find((x) => x.id === id);
    upd(i, { materialId: id, unitCost: m ? String(m.unitCost) : '' });
  };
  const lineBad = (l) => !l.materialId || !(Number(l.qty) > 0) || !(Number(l.unitCost) > 0);
  const total = sum(lines, (l) => (Number(l.qty) || 0) * (Number(l.unitCost) || 0));
  const suppliers = [...new Set([...purchases.map((p) => p.supplier), ...activeMaterials.map((m) => m.supplier)].filter(Boolean))];
  const headErr = !head.supplier.trim() ? 'Enter the supplier' : '';
  const dateErr = head.date && head.date < dayOffset(-365) ? 'Choose a date within the past year' : !head.date ? 'Choose a date' : head.date > TODAY_ISO ? 'Date cannot be in the future' : '';

  const duplicate = head.invoice.trim() && purchases.some(p =>
    p.supplier.toLowerCase() === head.supplier.trim().toLowerCase() &&
    p.invoice?.trim().toLowerCase() === head.invoice.trim().toLowerCase());
  const save = () => {
    setTried(true);
    if (duplicate || headErr || dateErr || !lines.length || lines.some(lineBad)) return;
    submit(() => actions.recordPurchase({ ...head, supplier: head.supplier.trim(), invoice: head.invoice.trim(), requestId, lines }));
  };

  return (
    <Modal
      size="lg" title="Record purchase" subtitle="Saving adds the quantities to stock and updates unit costs (weighted average)." onClose={dismiss}
      footer={
        <>
          <span className="mr-auto self-center text-sm">Total <b className="text-adm-lime">{fmtLKR(total, 2)}</b></span>
          <Button disabled={saving} onClick={dismiss}>Cancel</Button>
          <Button variant="primary" disabled={!available || saving} onClick={save}>{saving ? 'Saving...' : 'Save purchase'}</Button>
        </>
      }
    >
      {failure && <p role="alert" className="mb-2 text-sm text-adm-red">{failure}</p>}
      {duplicate && <p role="alert" className="mb-2 text-sm text-adm-red">This supplier invoice is already recorded.</p>}
      <div className="grid gap-4 sm:grid-cols-3">
        <Field label="Purchase date" error={tried ? dateErr : ''}><input type="date" max={TODAY_ISO} min={dayOffset(-365)} className={inputCls} value={head.date} onChange={(e) => setHead({ ...head, date: e.target.value })} /></Field>
        <Field label="Supplier" error={tried ? headErr : ''}>
          <input maxLength={150} list="supplier-list" className={inputCls} value={head.supplier} onChange={(e) => setHead({ ...head, supplier: e.target.value })} placeholder="Supplier name" />
          <datalist id="supplier-list">{suppliers.map((s) => <option key={s} value={s} />)}</datalist>
        </Field>
        <Field label="Invoice no." hint="Optional"><input maxLength={100} className={inputCls} value={head.invoice} onChange={(e) => setHead({ ...head, invoice: e.target.value })} /></Field>
      </div>

      <h4 className="mb-2 mt-5 text-xs font-semibold text-adm-muted">Items purchased</h4>
      <div className="space-y-3">
        {lines.map((l, i) => {
          const m = activeMaterials.find((x) => x.id === l.materialId);
          return (
            <div key={i} className="rounded-lg border border-adm-line p-3">
              <div className="grid gap-3 sm:grid-cols-[1.6fr_1fr_1fr_auto]">
                <Field label="Material">
                  <select className={inputCls} value={l.materialId} onChange={(e) => pickMaterial(i, e.target.value)}>
                    <option value="">Choose material</option>
                    {activeMaterials.filter(x => !lines.some(other => other !== l && other.materialId === x.id)).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
                  </select>
                </Field>
                <Field label={`Quantity${m ? ` (${m.unit})` : ''}`} error={tried && l.materialId && !(Number(l.qty) > 0) ? 'Enter quantity' : ''}>
                  <input type="number" min="0" step="any" className={inputCls} value={l.qty} onChange={(e) => upd(i, { qty: e.target.value })} />
                </Field>
                <Field label={`Unit cost (LKR${m ? `/${m.unit}` : ''})`} error={tried && l.materialId && !(Number(l.unitCost) > 0) ? 'Enter cost' : ''}>
                  <input type="number" min="0" step="0.01" className={inputCls} value={l.unitCost} onChange={(e) => upd(i, { unitCost: e.target.value })} />
                </Field>
                <div className="flex items-end">{lines.length > 1 && <IconButton label="Remove item" icon={Trash2} tone="danger" onClick={() => setLines(lines.filter((_, idx) => idx !== i))} />}</div>
              </div>
              {tried && !l.materialId && <p className="mt-2 text-[11px] text-adm-red">Choose a material for this row</p>}
              {m && <p className="mt-2 text-[11px] text-adm-muted">Line total {fmtLKR((Number(l.qty) || 0) * (Number(l.unitCost) || 0), 2)} · currently {fmtNum(m.stock)} {m.unit} in stock</p>}
            </div>
          );
        })}
      </div>
      <Button className="mt-3" disabled={lines.length >= Math.min(50, activeMaterials.length)} icon={Plus} onClick={() => setLines([...lines, blankLine()])}>Add item</Button>
    </Modal>
  );
}

function PurchaseDetail({ purchase: p, onClose }) {
  const { materials } = useInventory();
  return (
    <Modal title={`Purchase ${p.id}`} subtitle={`${fmtDateFull(p.date)} · ${p.supplier}${p.invoice ? ` · Invoice ${p.invoice}` : ''}`} onClose={onClose} footer={<Button onClick={onClose}>Close</Button>}>
      <Table
        rowKey="materialId"
        columns={[
          { key: 'n', header: 'Material', render: (l) => materials.find((m) => m.id === l.materialId)?.name },
          { key: 'q', header: 'Quantity', align: 'right', render: (l) => `${fmtNum(l.qty)} ${materials.find((m) => m.id === l.materialId)?.unit}` },
          { key: 'c', header: 'Unit cost', align: 'right', render: (l) => fmtLKR(l.unitCost, 2) },
          { key: 't', header: 'Total', align: 'right', render: (l) => fmtLKR(l.qty * l.unitCost, 2) },
        ]}
        rows={p.lines}
      />
      <p className="mt-3 text-right text-sm">Purchase total <b className="text-adm-lime">{fmtLKR(p.total, 2)}</b></p>
    </Modal>
  );
}

export default function PurchasesPage() {
  const loc = useLocation();
  const { purchases, available, can } = useInventory();
  const [q, setQ] = useState('');
  const [form, setForm] = useState(() => (loc.state?.open ? { materialId: loc.state.materialId } : null));
  const [detail, setDetail] = useState(null);

  const month = purchases.filter((p) => p.date >= dayOffset(-29));
  const bySupplier = Object.create(null);
  month.forEach((p) => { bySupplier[p.supplier] = (bySupplier[p.supplier] || 0) + p.total; });
  const top = Object.entries(bySupplier).sort((a, b) => b[1] - a[1])[0];
  const rows = purchases.filter((p) => `${p.id} ${p.supplier} ${p.invoice}`.toLowerCase().includes(q.toLowerCase()));

  return (
    <div>
      <PageHeader eyebrow="Inventory" title="Purchases" subtitle="Supplier purchases and their stock and cost details." actions={can('purchases.record') && <Button variant="primary" icon={Plus} onClick={() => setForm({})}>Record purchase</Button>} />
      <RestockNotice />
      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-3">
        <StatCard label="Spent · last 30 days" value={available ? fmtLKR(sum(month, (p) => p.total), 2) : '—'} note={available ? `${month.length} purchases` : undefined} tone="muted" />
        <StatCard label="Top supplier" value={top ? top[0] : '—'} note={top ? fmtLKR(top[1], 2) : undefined} tone="muted" />
        <StatCard label="Latest purchase" value={purchases[0] ? purchases[0].id : '—'} note={purchases[0] ? fmtDateFull(purchases[0].date) : ''} tone="muted" />
      </div>
      <Card flush className="overflow-hidden" title="Purchase history">
        <div className="px-4 pb-3"><SearchBox value={q} onChange={setQ} placeholder="Search by reference, supplier or invoice" /></div>
        <Table
          rows={rows} empty={available ? 'No purchases found.' : 'Purchase history is unavailable.'} onRowClick={setDetail}
          columns={[
            { key: 'id', header: 'Reference', render: (p) => <span className="font-semibold">{p.id}</span> },
            { key: 'by', header: 'Received by', render: p => p.by || '—' },
            { key: 'date', header: 'Date', render: (p) => fmtDateFull(p.date) },
            { key: 'supplier', header: 'Supplier' },
            { key: 'invoice', header: 'Invoice', render: (p) => p.invoice || <span className="text-adm-muted">—</span> },
            { key: 'items', header: 'Items', render: (p) => <Badge>{p.lines.length} item{p.lines.length === 1 ? '' : 's'}</Badge> },
            { key: 'total', header: 'Total', align: 'right', render: (p) => fmtLKR(p.total, 2) },
            { key: 'a', header: '', align: 'right', render: (p) => <IconButton label={`View ${p.id}`} icon={Eye} onClick={(e) => { e.stopPropagation(); setDetail(p); }} /> },
          ]}
        />
      </Card>
      {can('purchases.record') && form && <PurchaseForm presetMaterialId={form.materialId} onClose={() => setForm(null)} />}
      {detail && <PurchaseDetail purchase={detail} onClose={() => setDetail(null)} />}
    </div>
  );
}
