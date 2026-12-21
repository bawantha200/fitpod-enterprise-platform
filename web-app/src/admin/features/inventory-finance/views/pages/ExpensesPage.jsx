import { useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import useInventory from '../../../../../staff/features/inventory-management/viewmodels/useInventory';
import { EXPENSE_CATEGORIES } from '../../../../../staff/features/inventory-management/config/moduleConfig';
import { TODAY_ISO, dayOffset, fmtDateFull, fmtLKR, sum } from '../../../../../staff/features/inventory-management/models/inventoryHelpers';
import { Badge, Button, Card, ConfirmDialog, Field, IconButton, Modal, PageHeader, StatCard, Table, inputCls } from '../../../../../staff/features/inventory-management/views/components/ui';
import { HBarList } from '../../../../../staff/features/inventory-management/views/components/charts';

function ExpenseForm({ onClose }) {
  const { actions } = useInventory();
  const [f, setF] = useState({ date: TODAY_ISO, category: EXPENSE_CATEGORIES[0], description: '', amount: '', period: 'one-time' });
  const [tried, setTried] = useState(false);
  const errs = {
    description: !f.description.trim() ? 'Describe the expense' : '',
    amount: !(Number(f.amount) > 0) ? 'Enter an amount above 0' : '',
    date: !f.date ? 'Choose a date' : f.date > TODAY_ISO ? 'Date cannot be in the future' : '',
  };
  const save = () => { setTried(true); if (Object.values(errs).some(Boolean)) return; actions.addExpense({ ...f, description: f.description.trim() }); onClose(); };
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  return (
    <Modal size="sm" title="Add expense" subtitle="Running costs reduce your net profit." onClose={onClose} footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" onClick={save}>Add expense</Button></>}>
      <div className="space-y-4">
        <Field label="Description" error={tried ? errs.description : ''}><input className={inputCls} value={f.description} onChange={set('description')} placeholder="e.g. Blender repair" autoFocus /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Category"><select className={inputCls} value={f.category} onChange={set('category')}>{EXPENSE_CATEGORIES.map((c) => <option key={c}>{c}</option>)}</select></Field>
          <Field label="Amount (LKR)" error={tried ? errs.amount : ''}><input type="number" min="0" className={inputCls} value={f.amount} onChange={set('amount')} /></Field>
        </div>
        <Field label={f.period === 'monthly' ? 'Starts on' : 'Date'} error={tried ? errs.date : ''}><input type="date" max={TODAY_ISO} className={inputCls} value={f.date} onChange={set('date')} /></Field>
        <Field label="Type" hint={f.period === 'monthly' ? 'Counted every month, spread evenly per day.' : 'Counted once, on its date.'}>
          <select className={inputCls} value={f.period} onChange={set('period')}><option value="one-time">One-time</option><option value="monthly">Monthly</option></select>
        </Field>
      </div>
    </Modal>
  );
}

export default function ExpensesPage() {
  const { expenses, actions } = useInventory();
  const [add, setAdd] = useState(false);
  const [del, setDel] = useState(null);
  const [cat, setCat] = useState('All');

  const monthly = expenses.filter((e) => e.period === 'monthly');
  const oneTime30 = expenses.filter((e) => e.period === 'one-time' && e.date >= dayOffset(-29));
  const byCat = {};
  [...monthly, ...oneTime30].forEach((e) => { byCat[e.category] = (byCat[e.category] || 0) + e.amount; });
  const chart = Object.entries(byCat).map(([label, value]) => ({ label, value })).sort((a, b) => b.value - a.value);
  const rows = expenses.filter((e) => cat === 'All' || e.category === cat).sort((a, b) => b.date.localeCompare(a.date));

  return (
    <div>
      <PageHeader eyebrow="Profit analysis" title="Cafe expenses" subtitle="Rent, wages and other running costs used in your profit calculation." actions={<Button variant="primary" icon={Plus} onClick={() => setAdd(true)}>Add expense</Button>} />
      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-3">
        <StatCard label="Monthly costs" value={fmtLKR(sum(monthly, (e) => e.amount))} note={`${monthly.length} recurring`} tone="muted" />
        <StatCard label="One-time · 30 days" value={fmtLKR(sum(oneTime30, (e) => e.amount))} note={`${oneTime30.length} expenses`} tone="muted" />
        <StatCard label="Total · 30 days" value={fmtLKR(sum(monthly, (e) => e.amount) + sum(oneTime30, (e) => e.amount))} note="Recurring + one-time" tone="warn" />
      </div>
      <div className="grid gap-4 xl:grid-cols-3">
        <Card className="xl:col-span-2" flush title="All expenses" action={<select aria-label="Category" className={`${inputCls} w-auto py-1.5`} value={cat} onChange={(e) => setCat(e.target.value)}><option>All</option>{EXPENSE_CATEGORIES.map((c) => <option key={c}>{c}</option>)}</select>}>
          <Table
            rows={rows} empty="No expenses recorded."
            columns={[
              { key: 'd', header: 'Date', render: (e) => fmtDateFull(e.date) },
              { key: 'x', header: 'Expense', render: (e) => <div><p className="font-semibold">{e.description}</p><p className="text-[11px] text-adm-muted">{e.category}</p></div> },
              { key: 't', header: 'Type', render: (e) => <Badge tone={e.period === 'monthly' ? 'lime' : 'grey'}>{e.period === 'monthly' ? 'Monthly' : 'One-time'}</Badge> },
              { key: 'a', header: 'Amount', align: 'right', render: (e) => fmtLKR(e.amount) },
              { key: 'r', header: '', align: 'right', render: (e) => <IconButton label={`Delete ${e.description}`} icon={Trash2} tone="danger" onClick={() => setDel(e)} /> },
            ]}
          />
        </Card>
        <Card title="By category" subtitle="Monthly + last 30 days"><HBarList items={chart} format={fmtLKR} /></Card>
      </div>
      {add && <ExpenseForm onClose={() => setAdd(false)} />}
      {del && <ConfirmDialog danger title="Delete this expense?" confirmLabel="Delete" message={`"${del.description}" (${fmtLKR(del.amount)}) will be removed from profit calculations.`} onConfirm={() => actions.removeExpense(del.id)} onClose={() => setDel(null)} />}
    </div>
  );
}
