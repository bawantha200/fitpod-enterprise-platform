import StockEntry from '../components/StockEntry';
import useInventorySave from '../../viewmodels/useInventorySave';
import { useState } from 'react';
import { Eye, Pencil, Plus, Power, Tags } from 'lucide-react';
import RestockNotice from '../components/RestockNotice';
import useInventory from '../../viewmodels/useInventory';
import { fmtDateFull, fmtDate, fmtLKR, fmtNum, stockState } from '../../models/inventoryHelpers';
import {
  Badge, Button, Card, Field, IconButton, Modal, PageHeader, SearchBox, StockBar, Table, inputCls, StockBadge,
} from '../components/ui';

export function MaterialForm({ material, onClose }) {
  const { categories, units, materials, actions, available } = useInventory();
  const editing = !!material;
  const [f, setF] = useState({
    name: material?.name ?? '', category: material?.category ?? categories[0] ?? '', unit: material?.unit ?? units[0] ?? '',
    stock: '', minStock: material?.minStock ?? '', unitCost: material?.unitCost ?? '', supplier: material?.supplier ?? '', expiry: material?.expiry ?? '',
  });
  const { saving, failure, submit, dismiss } = useInventorySave(onClose);
  const [tried, setTried] = useState(false);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });

  const decimal = value => /^\d{1,9}(?:\.\d{1,3})?$/.test(value);
  const errors = {
    name: !f.name.trim() ? 'Enter a material name' : materials.some((m) => m.id !== material?.id && m.name.toLowerCase() === f.name.trim().toLowerCase()) ? 'This material already exists' : '',
    minStock: !decimal(f.minStock) ? 'Enter zero or more with up to three decimal places' : '',
    unitCost: !decimal(f.unitCost) || Number(f.unitCost) <= 0 ? 'Enter a positive cost with up to three decimal places' : '',
    stock: !editing && f.stock !== '' && !decimal(f.stock) ? 'Enter zero or more with up to three decimal places' : '',
  };
  const valid = !Object.values(errors).some(Boolean);
  const show = (k) => (tried ? errors[k] : '');

  const save = () => {
    setTried(true);
    if (!valid) return;
    submit(() => editing ? actions.updateMaterial(material.id, f) : actions.addMaterial(f));
  };

  return (
    <Modal
      title={editing ? `Edit ${material.name}` : 'Add raw material'}
      subtitle={editing ? material.code : 'Create an ingredient you buy and stock.'}
      onClose={dismiss}
      footer={<><Button disabled={saving} onClick={dismiss}>Cancel</Button><Button variant="primary" disabled={!available || saving} onClick={save}>{editing ? 'Save changes' : 'Add material'}</Button></>}
    >
      {failure && <p role="alert" className="mb-3 text-sm text-adm-red">{failure}</p>}
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Material name" error={show('name')} className="sm:col-span-2">
          <input className={inputCls} value={f.name} onChange={set('name')} placeholder="e.g. Greek yogurt" autoFocus />
        </Field>
        <Field label="Category"><select className={inputCls} value={f.category} onChange={set('category')}>{categories.map((c) => <option key={c}>{c}</option>)}</select></Field>
        <Field label="Measurement unit" hint={editing ? 'Recipes use this unit' : undefined}>
          <select className={inputCls} value={f.unit} onChange={set('unit')} disabled={editing}>{units.map((u) => <option key={u}>{u}</option>)}</select>
        </Field>
        <Field label={`Minimum stock level (${f.unit})`} error={show('minStock')} hint="You get an alert at or below this level">
          <input type="number" min="0" className={inputCls} value={f.minStock} onChange={set('minStock')} />
        </Field>
        <Field label={`Unit cost (LKR per ${f.unit})`} error={show('unitCost')}>
          <input type="number" min="0" step="0.01" className={inputCls} value={f.unitCost} onChange={set('unitCost')} />
        </Field>
        <Field label="Main supplier"><input className={inputCls} value={f.supplier} onChange={set('supplier')} placeholder="Supplier name" /></Field>
        {!editing && (
          <Field label={`Opening stock (${f.unit})`} error={show('stock')} hint="Optional. Later changes go through purchases or adjustments." className="sm:col-span-2">
            <input type="number" min="0" className={inputCls} value={f.stock} onChange={set('stock')} />
          </Field>
        )}
      </div>
    </Modal>
  );
}

function CategoriesUnits({ onClose }) {
  const { categories, units, actions, available, allowMetadata } = useInventory();
  const [cat, setCat] = useState('');
  const [unit, setUnit] = useState('');
  const dup = (list, v) => list.some((x) => x.toLowerCase() === v.trim().toLowerCase());
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const add = async (list, v, fn, reset) => {
    if (pending || !available || !allowMetadata || !v.trim() || dup(list,v)) return;
    setPending(true);
    setError('');
    try {
      await fn(v.trim());
      reset('');
    } catch (err) {
      setError(err.status === 409 ? 'Already saved. Refresh to see the latest list.' : 'Could not save this option. Try again.');
    } finally {
      setPending(false);
    }
  };
  return (
    <Modal title="Categories & units" subtitle="Used when adding raw materials." onClose={onClose} footer={<Button variant="primary" onClick={onClose}>Done</Button>}>
      {error && <p role="alert" className="text-adm-red">{error}</p>}
      <div className="grid gap-6 sm:grid-cols-2">
        {[
          { title: 'Material categories', list: categories, val: cat, setVal: setCat, fn: actions.addCategory, ph: 'New category' },
          { title: 'Measurement units', list: units, val: unit, setVal: setUnit, fn: actions.addUnit, ph: 'New unit (e.g. tbsp)' },
        ].map((s) => (
          <div key={s.title}>
            <h4 className="mb-2 text-xs font-semibold text-adm-muted">{s.title}</h4>
            <div className="mb-3 flex flex-wrap gap-1.5">{s.list.map((x) => <span key={x} className="rounded-md bg-adm-chip px-2 py-1 text-xs">{x}</span>)}</div>
            <div className="flex gap-2">
              <input disabled={pending || !allowMetadata} maxLength={s.list === units ? 24 : 100} aria-label={s.ph} className={inputCls} value={s.val} placeholder={s.ph} onChange={(e) => s.setVal(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && add(s.list, s.val, s.fn, s.setVal)} />
              <Button icon={Plus} onClick={() => add(s.list, s.val, s.fn, s.setVal)} disabled={pending || !allowMetadata || !available || !s.val.trim() || dup(s.list, s.val)}>Add</Button>
            </div>
            {s.val.trim() && dup(s.list, s.val) && <p className="mt-1 text-[11px] text-adm-red">Already in the list</p>}
          </div>
        ))}
      </div>
    </Modal>
  );
}

function MaterialAction({ material, used, onClose }) {
  const { actions } = useInventory();
  const { saving, failure, submit, dismiss } = useInventorySave(onClose);
  const label = material.active ? 'Deactivate' : 'Reactivate';
  const save = () => submit(() => actions.setActive(material.id, !material.active));
  return <Modal title={label + ' ' + material.name} onClose={dismiss}
    footer={<><Button disabled={saving} onClick={dismiss}>Cancel</Button>
      <Button variant="primary" disabled={saving} onClick={save}>{label}</Button></>}>
    {failure && <p role="alert" className="text-adm-red">{failure}</p>}
    <p>{material.active
      ? (used ? 'Used in ' + used + ' recipe(s). ' : '') + 'Hide from new purchases, wastage and alerts? Existing records and stock will stay.'
      : 'Make this material available for purchases, wastage and alerts again?'}</p>
  </Modal>;
}

function MaterialDetail({ material: m, onClose }) {
  const { recipes, menuItems, movements } = useInventory();
  const usedIn = menuItems.filter((i) => recipes[i.id]?.some((r) => r.materialId === m.id));
  const recent = movements.filter((x) => x.materialId === m.id).slice(0, 5);
  return (
    <Modal
      size="lg" title={m.name} subtitle={`${m.code} · ${m.category}`} onClose={onClose}
    >
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[
          ['In stock', `${fmtNum(m.stock)} ${m.unit}`], ['Minimum level', `${fmtNum(m.minStock)} ${m.unit}`],
          ['Unit cost', `${fmtLKR(m.unitCost, 2)}/${m.unit}`], ['Stock value', fmtLKR(m.stock * m.unitCost)],
        ].map(([k, v]) => (
          <div key={k} className="rounded-lg bg-adm-chip p-3"><p className="text-[11px] text-adm-muted">{k}</p><p className="mt-0.5 text-sm font-bold">{v}</p></div>
        ))}
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-adm-muted">
        {<StockBadge state={stockState(m)} />}
        {!m.active && <Badge>Inactive</Badge>}
        <span>Supplier: <span className="text-white">{m.supplier || '—'}</span></span>
      </div>
      <div className="mt-5 grid gap-5 sm:grid-cols-2">
        <div>
          <h4 className="mb-2 text-xs font-semibold text-adm-muted">Used in recipes</h4>
          {usedIn.length ? <ul className="space-y-1.5 text-[13px]">{usedIn.map((i) => <li key={i.id}>{i.name} <span className="text-adm-muted">· {fmtNum(recipes[i.id].find((r) => r.materialId === m.id).qty)} {m.unit}</span></li>)}</ul> : <p className="text-xs text-adm-muted">Not used in any recipe yet.</p>}
        </div>
        <div>
          <h4 className="mb-2 text-xs font-semibold text-adm-muted">Latest movements</h4>
          {recent.length ? <ul className="space-y-1.5 text-[13px]">{recent.map((x) => <li key={x.id} className="flex justify-between gap-2"><span className="text-adm-muted">{fmtDate(x.date)} · {x.ref}</span><span className={x.qty > 0 ? 'text-adm-green' : ''}>{x.qty > 0 ? '+' : ''}{fmtNum(x.qty)}</span></li>)}</ul> : <p className="text-xs text-adm-muted">No movements yet.</p>}
        </div>
      </div>
    </Modal>
  );
}

export default function RawMaterialsPage() {
  const { materials, categories, recipes, menuItems, available, can } = useInventory();
  const [q, setQ] = useState('');
  const [cat, setCat] = useState('All');
  const [status, setStatus] = useState('all');
  const [dialog, setDialog] = useState(null); // {type, material}

  const rows = materials.filter((m) => {
    const s = stockState(m);
    return (
      (m.name.toLowerCase().includes(q.toLowerCase()) || (m.code || '').toLowerCase().includes(q.toLowerCase())) &&
      (cat === 'All' || m.category === cat) &&
      (status === 'all' ? true : status === 'inactive' ? !m.active : m.active && s === status)
    );
  });
  const usedCount = (id) => menuItems.filter((i) => recipes[i.id]?.some((r) => r.materialId === id)).length;

  const columns = [
    { key: 'name', header: 'Material', render: (m) => <div><p className="font-semibold">{m.name}</p><p className="text-[11px] text-adm-muted">{m.code} · {m.category}</p></div> },
    { key: 'createdDate', header: 'Date added', render: m => m.createdDate ? fmtDateFull(m.createdDate) : 'Unknown' },
    { key: 'stock', header: 'In stock', render: (m) => <div className="space-y-1.5"><span className="tabular-nums">{fmtNum(m.stock)} {m.unit}</span><StockBar stock={m.stock} min={m.minStock} /></div> },
    { key: 'min', header: 'Minimum', render: (m) => <span className="tabular-nums text-adm-muted">{fmtNum(m.minStock)} {m.unit}</span> },
    { key: 'cost', header: 'Unit cost', align: 'right', render: (m) => `${fmtLKR(m.unitCost, 2)}/${m.unit}` },
    { key: 'status', header: 'Status', render: (m) => (m.active ? <StockBadge state={stockState(m)} /> : <Badge>Inactive</Badge>) },
    {
      key: 'actions', header: '', align: 'right',
      render: (m) => (
        <div className="flex justify-end gap-0.5" onClick={(e) => e.stopPropagation()}>
          {m.active && can('purchases.record') && <IconButton label={'Restock ' + m.name} icon={Plus} onClick={() => setDialog({type:'restock',material:m})} />}
          <IconButton label={`View ${m.name}`} icon={Eye} onClick={() => setDialog({ type: 'view', material: m })} />
          <IconButton label={`Edit ${m.name}`} icon={Pencil} disabled={!can('materials.update')} onClick={() => setDialog({ type: 'edit', material: m })} />
          <IconButton label={m.active ? `Deactivate ${m.name}` : `Reactivate ${m.name}`} icon={Power} disabled={!available || !can('materials.update')} tone={m.active ? 'danger' : 'quiet'} onClick={() => setDialog({ type: 'status', material: m })} />
        </div>
      ),
    },
  ];

  return (
    <div>
      <PageHeader
        eyebrow="Inventory" title="Raw materials"
        subtitle="Every ingredient you buy, with its stock level, unit and minimum level."
        actions={<><Button icon={Tags} onClick={() => setDialog({ type: 'meta' })}>Categories & units</Button><Button variant="primary" icon={Plus} disabled={!can('materials.create')} onClick={() => setDialog({ type: 'add' })}>Add raw material</Button></>}
      />
      <RestockNotice />
      <Card flush className="overflow-hidden">
        <div className="flex flex-wrap gap-2 px-4 pb-3">
          <SearchBox className="min-w-[200px] flex-1" value={q} onChange={setQ} placeholder="Search by name or code" />
          <select aria-label="Category" className={`${inputCls} w-auto`} value={cat} onChange={(e) => setCat(e.target.value)}>
            <option>All</option>{categories.map((c) => <option key={c}>{c}</option>)}
          </select>
          <select aria-label="Status" className={`${inputCls} w-auto`} value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="all">All statuses</option><option value="ok">In stock</option><option value="low">Low stock</option><option value="out">Out of stock</option><option value="inactive">Inactive</option>
          </select>
        </div>
        <Table columns={columns} rows={rows} empty={available ? 'No raw materials match your filters.' : 'Raw material data is unavailable.'} onRowClick={(m) => setDialog({ type: 'view', material: m })} />
      </Card>

      {dialog?.type === 'restock' && <StockEntry material={dialog.material} onClose={() => setDialog(null)} />}
      {dialog?.type === 'add' && <MaterialForm onClose={() => setDialog(null)} />}
      {dialog?.type === 'edit' && <MaterialForm material={dialog.material} onClose={() => setDialog(null)} />}
      {dialog?.type === 'meta' && <CategoriesUnits onClose={() => setDialog(null)} />}
      {dialog?.type === 'view' && <MaterialDetail material={dialog.material} onClose={() => setDialog(null)} />}
      {dialog?.type === 'status' && (
        <MaterialAction material={dialog.material}
          used={usedCount(dialog.material.id)} onClose={() => setDialog(null)} />
      )}
    </div>
  );
}
