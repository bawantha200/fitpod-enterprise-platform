import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Banknote, PiggyBank, Receipt, TrendingUp } from 'lucide-react';
import { useProfitAnalysis } from '../../../../../staff/features/inventory-management/viewmodels/useProfitAnalysis';
import { fmtDate, fmtLKR, fmtNum, fmtPct } from '../../../../../staff/features/inventory-management/models/inventoryHelpers';
import { Badge, Callout, Card, PageHeader, Segmented, StatCard, Table } from '../../../../../staff/features/inventory-management/views/components/ui';
import { HBarList, LineChart } from '../../../../../staff/features/inventory-management/views/components/charts';
const BASE_PATH = '/admin/inventory';

const RANGES = [{ value: 7, label: 'Last 7 days' }, { value: 30, label: 'Last 30 days' }, { value: 90, label: 'Last 90 days' }];
const mTone = (m) => (m >= 60 ? 'green' : m >= 40 ? 'amber' : 'red');

function Row({ label, value, strong, sign, tone }) {
  return (
    <div className={`flex items-center justify-between gap-3 py-2.5 text-[13px] ${strong ? 'border-t border-adm-line font-bold' : ''}`}>
      <span className={strong ? '' : 'text-adm-muted'}>{label}</span>
      <span className={`tabular-nums ${tone ?? ''}`}>{sign}{fmtLKR(Math.abs(value))}</span>
    </div>
  );
}

export default function ProfitPage() {
  const [days, setDays] = useState(30);
  const p = useProfitAnalysis(days);
  const low = p.items.filter((i) => i.margin < 40);
  const best = p.items.reduce((a, b) => (b.margin > a.margin ? b : a), p.items[0]);
  const worst = p.items.reduce((a, b) => (b.margin < a.margin ? b : a), p.items[0]);
  const step = days > 30 ? 7 : 1; // weekly points for 90 days keeps the chart readable
  const pts = days > 30 ? p.daily.filter((_, i) => i % step === step - 1 || i === p.daily.length - 1) : p.daily;

  return (
    <div>
      <PageHeader eyebrow="Profit analysis" title="What the cafe really earns." subtitle="Revenue minus ingredient cost, wastage and running costs."
        actions={<Segmented label="Period" value={days} onChange={setDays} options={RANGES} />} />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <StatCard icon={Banknote} label="Revenue" value={fmtLKR(p.revenue)} note={`${days} days`} tone="muted" />
        <StatCard icon={TrendingUp} label="Ingredient cost" value={fmtLKR(p.cogs)} note={`${fmtPct((p.cogs / (p.revenue || 1)) * 100)} of revenue`} tone="muted" />
        <StatCard icon={PiggyBank} label="Gross profit" value={fmtLKR(p.gross)} note={`${fmtPct(p.grossMargin)} margin`} tone="good" />
        <StatCard icon={Receipt} label="Wastage + expenses" value={fmtLKR(p.wasteCost + p.opex)} note={`Wastage ${fmtLKR(p.wasteCost)}`} tone="warn" />
        <StatCard label="Net profit" value={fmtLKR(p.net)} note={`${fmtPct(p.netMargin)} net margin`} tone={p.net >= 0 ? 'good' : 'bad'} />
      </div>

      <div className="mt-4 grid gap-4 xl:grid-cols-3">
        <Card className="xl:col-span-2" title="Revenue, cost and profit" subtitle={days > 30 ? 'Weekly points' : 'Daily'}>
          <LineChart
            labels={pts.map((d) => fmtDate(d.date))}
            format={fmtLKR}
            series={[
              { name: 'Revenue', color: '#B6FF00', values: pts.map((d) => d.revenue) },
              { name: 'Ingredient cost', color: '#ffaf55', values: pts.map((d) => d.cogs) },
              { name: 'Gross profit', color: '#52d98b', values: pts.map((d) => d.gross) },
            ]}
          />
        </Card>
        <Card title="Profit & loss" subtitle={`Last ${days} days`}>
          <Row label="Revenue" value={p.revenue} />
          <Row label="Ingredient cost" value={p.cogs} sign="− " />
          <Row label="Gross profit" value={p.gross} strong tone="text-adm-lime" />
          <Row label="Wastage" value={p.wasteCost} sign="− " />
          <Row label="Running expenses" value={p.opex} sign="− " />
          <Row label="Net profit" value={p.net} strong sign={p.net < 0 ? '− ' : ''} tone={p.net >= 0 ? 'text-adm-lime' : 'text-adm-red'} />
          <p className="mt-2 text-[11px] text-adm-muted">Monthly expenses are spread evenly per day. <Link to={`${BASE_PATH}/expenses`} className="text-adm-lime underline">Manage expenses</Link></p>
        </Card>
      </div>

      {p.items.length > 0 && (
        <div className="mt-4 grid gap-3 md:grid-cols-2">
          <Callout tone="green" title={`Best margin: ${best.name} (${fmtPct(best.margin)})`}>Earns {fmtLKR(best.revenue / best.units - best.unitCost)} on every serving.</Callout>
          <Callout tone={low.length ? 'amber' : 'green'} title={low.length ? `${low.length} item${low.length === 1 ? '' : 's'} under 40% margin` : 'All items above 40% margin'}>
            {low.length ? `Lowest: ${worst.name} at ${fmtPct(worst.margin)}. Consider a price change or smaller portions.` : 'Pricing is healthy across the menu.'}
          </Callout>
        </div>
      )}

      <div className="mt-4 grid gap-4 xl:grid-cols-3">
        <Card className="xl:col-span-2" flush title="Item profitability" subtitle="Based on current ingredient costs">
          <Table
            rowKey="id" rows={p.items} empty="No sales in this period."
            columns={[
              { key: 'n', header: 'Menu item', render: (i) => <div><p className="font-semibold">{i.name}</p><p className="text-[11px] text-adm-muted">{i.category}</p></div> },
              { key: 'u', header: 'Sold', align: 'right', render: (i) => fmtNum(i.units, 0) },
              { key: 'r', header: 'Revenue', align: 'right', render: (i) => fmtLKR(i.revenue) },
              { key: 'c', header: 'Ingredient cost', align: 'right', render: (i) => fmtLKR(i.cogs) },
              { key: 'p', header: 'Gross profit', align: 'right', render: (i) => <span className="font-semibold">{fmtLKR(i.profit)}</span> },
              { key: 'm', header: 'Margin', render: (i) => <Badge tone={mTone(i.margin)}>{fmtPct(i.margin)}</Badge> },
            ]}
          />
        </Card>
        <div className="space-y-4">
          <Card title="Ingredient cost by category"><HBarList items={p.categoryCost} format={fmtLKR} /></Card>
          <Card title="Expenses by category"><HBarList items={p.expenseByCategory} format={fmtLKR} /></Card>
        </div>
      </div>
    </div>
  );
}
