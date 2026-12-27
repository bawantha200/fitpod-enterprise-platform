import useInventorySave from '../../viewmodels/useInventorySave';
import { useState } from 'react';
import { useLocation } from 'react-router-dom';
import { Plus } from 'lucide-react';
import useInventory from '../../viewmodels/useInventory';
import { WASTAGE_REASONS } from '../../config/moduleConfig';
import { dayOffset, fmtDateFull, fmtLKR, fmtNum, sum } from '../../models/inventoryHelpers';
import { Badge, Button, Card, Field, Modal, PageHeader, StatCard, Table, inputCls } from '../components/ui';
import { HBarList } from '../components/charts';

function WastageForm({ presetId, onClose }) {
  const { activeMaterials, actions, available } = useInventory();
  const [f, setF] = useState(() => ({ requestId: crypto.randomUUID(), materialId: presetId ?? '', qty: '', reason: WASTAGE_REASONS[0], note: '' }));
  const { saving, failure, submit, dismiss } = useInventorySave(onClose,
    'Could not record wastage. Refresh to check available stock and recent entries before retrying.');
  const [tried, setTried] = useState(false);
  const m = activeMaterials.find((x) => x.id === f.materialId);
  const q = Number(f.qty);
  const errs = {
    materialId: !m ? 'Choose a material' : m.stock <= 0 ? 'This material has no stock to discard' : '',
    qty: !(q > 0) || !/^\d{1,9}(?:\.\d{1,3})?$/.test(f.qty) ? 'Enter a positive quantity with up to three decimal places' : m && q > m.stock ? `Only ${fmtNum(m.stock)} ${m.unit} in stock` : '',
  };
  const save = () => { setTried(true); if (errs.materialId || errs.qty) return; submit(() => actions.recordWastage(f)); };
  return (
    <Modal size="sm" title="Record wastage" subtitle="Recording wastage immediately reduces the available stock." onClose={dismiss}
      footer={<><Button disabled={saving} onClick={dismiss}>Cancel</Button><Button variant="primary" disabled={!available || saving} onClick={save}>Record wastage</Button></>}>
      {failure && <p role="alert" className="mb-3 text-sm text-adm-red">{failure}</p>}
      <div className="space-y-4">
        <Field label="Material" error={tried ? errs.materialId : ''}>
          <select className={inputCls} value={f.materialId} onChange={(e) => setF({ ...f, materialId: e.target.value })}>
            <option value="">Choose material</option>{activeMaterials.map((x) => <option key={x.id} value={x.id}>{x.name} ({fmtNum(x.stock)} {x.unit})</option>)}
          </select>
        </Field>
        <Field label={`Quantity wasted${m ? ` (${m.unit})` : ''}`} error={tried || f.qty ? errs.qty : ''}>
          <input type="number" min="0" step="any" className={inputCls} value={f.qty} onChange={(e) => setF({ ...f, qty: e.target.value })} />
        </Field>
        <Field label="Reason"><select className={inputCls} value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })}>{WASTAGE_REASONS.map((r) => <option key={r}>{r}</option>)}</select></Field>
        <Field label="Note" hint="Optional"><input maxLength={500} className={inputCls} value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} /></Field>
        {m && q > 0 && !errs.qty && <p className="text-xs text-adm-muted">Estimated loss <b className="text-adm-red">{m.unitCost == null ? 'Unavailable' : fmtLKR(q * m.unitCost, 2)}</b> · Remaining stock: {fmtNum(m.stock - q, 3)} {m.unit}</p>}
      </div>
    </Modal>
  );
}

export default function WastagePage() {
  const loc = useLocation();
  const { wastage, materials, available, can } = useInventory();
  const [form, setForm] = useState(() => (loc.state?.open ? { id: loc.state.materialId } : null));
  const [reason, setReason] = useState('All');
  const nameOf = (id) => materials.find((m) => m.id === id);

  const month = wastage.filter((w) => w.date >= dayOffset(-29));
  const byReason = Object.create(null); const byMat = Object.create(null);
  month.forEach((w) => { byReason[w.reason] = (byReason[w.reason] || 0) + w.cost; byMat[nameOf(w.materialId)?.name] = (byMat[nameOf(w.materialId)?.name] || 0) + w.cost; });
  const toList = (o) => Object.entries(o).map(([label, value]) => ({ label, value })).sort((a, b) => b.value - a.value);
  const reasons = toList(byReason); const mats = toList(byMat);
  const rows = wastage.filter((w) => reason === 'All' || w.reason === reason);

  return (
    <div>
      <PageHeader eyebrow="Inventory" title="Wastage" subtitle="Track discarded ingredients so you can see what waste costs." actions={can('waste.record') && <Button variant="primary" icon={Plus} onClick={() => setForm({})}>Add wastage</Button>} />
      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Waste cost · 30 days" value={available ? fmtLKR(sum(month, (w) => w.cost)) : '—'} note={available ? `${month.length} entries` : undefined} tone="muted" />
        <StatCard label="Most common reason" value={reasons[0]?.label ?? '—'} note={reasons[0] ? fmtLKR(reasons[0].value) : ''} tone="muted" />
        <StatCard label="Costliest material" value={mats[0]?.label ?? '—'} note={mats[0] ? fmtLKR(mats[0].value) : ''} tone="muted" />
        <StatCard label="Today" value={available ? fmtLKR(sum(wastage.filter((w) => w.date === dayOffset(0)), (w) => w.cost)) : '—'} note="Wastage cost today" tone="muted" />
      </div>
      <div className="grid gap-4 xl:grid-cols-3">
        <Card className="xl:col-span-2" flush title="Wastage history" action={<select aria-label="Reason" className={`${inputCls} w-auto py-1.5`} value={reason} onChange={(e) => setReason(e.target.value)}><option>All</option>{WASTAGE_REASONS.map((r) => <option key={r}>{r}</option>)}</select>}>
          <Table
            rows={rows} empty={available ? 'No wastage recorded.' : 'Wastage history is unavailable.'}
            columns={[
              { key: 'd', header: 'Date & time', render: w => [fmtDateFull(w.date), w.time].filter(Boolean).join(' · ') },
              { key: 'by', header: 'Recorded by', render: w => w.by || '—' },
              { key: 'm', header: 'Material', render: (w) => <div><p className="font-semibold">{nameOf(w.materialId)?.name}</p>{w.note && <p className="text-[11px] text-adm-muted">{w.note}</p>}</div> },
              { key: 'q', header: 'Quantity', align: 'right', render: (w) => `${fmtNum(w.qty, 3)} ${nameOf(w.materialId)?.unit}` },
              { key: 'r', header: 'Reason', render: (w) => <Badge tone={w.reason === 'Expired' ? 'red' : 'amber'}>{w.reason}</Badge> },
              { key: 'c', header: 'Cost', align: 'right', render: (w) => w.cost == null ? 'Unavailable' : fmtLKR(w.cost, 2) },
            ]}
          />
        </Card>
        <Card title="Cost by reason" subtitle="Last 30 days"><HBarList items={reasons} format={fmtLKR} empty={available ? 'No wastage in this period' : 'Wastage costs are unavailable'} /></Card>
      </div>
      {can('waste.record') && form && <WastageForm presetId={form.id} onClose={() => setForm(null)} />}
    </div>
  );
}
