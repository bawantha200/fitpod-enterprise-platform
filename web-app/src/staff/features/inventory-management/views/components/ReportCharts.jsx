import { useMemo } from 'react';
import { reportCharts } from '../../models/reportCharts';
import { fmtLKR, fmtDate, fmtDateFull, fmtNum } from '../../models/inventoryHelpers';
import { Card } from './ui';
import { HBarList, LineChart } from './charts';

const states = [
  ['ok', 'In stock', 'var(--color-adm-green)'],
  ['low', 'Low stock', 'var(--color-adm-orange)'],
  ['out', 'Out of stock', 'var(--color-adm-red)'],
];

function StockBreakdown({ stock }) {
  const total = stock.ok + stock.low + stock.out;
  if (!total) return <p className="py-8 text-center text-sm text-adm-muted">No active materials.</p>;
  const green = 100 * stock.ok / total;
  const amber = 100 * (stock.ok + stock.low) / total;
  const background = `conic-gradient(var(--color-adm-green) 0 ${green}%, var(--color-adm-orange) ${green}% ${amber}%, var(--color-adm-red) ${amber}% 100%)`;
  return <div className="flex flex-wrap items-center justify-center gap-6 py-3">
    <div style={{ background }} className="grid size-40 shrink-0 place-items-center rounded-full">
      <div className="grid size-32 place-content-center rounded-full bg-adm-card text-center">
        <b className="text-3xl tabular-nums">{total}</b>
        <span className="text-xs text-adm-muted">{total === 1 ? 'Material' : 'Materials'}</span>
      </div>
    </div>
    <ul className="min-w-40 flex-1 divide-y divide-adm-line text-sm">
      {states.map(([key, label, color]) => <li key={key} className="flex items-center gap-2 py-3">
        <span className="size-2.5 rounded-full" style={{ background: color }} />
        {label}<b className="ml-auto tabular-nums">{stock[key]}</b>
        <span className="w-11 text-right text-xs text-adm-muted">{Math.round(stock[key] / total * 100)}%</span>
      </li>)}
    </ul>
  </div>;
}

export default function ReportCharts({ materials, movements, material, from, to }) {
  const { stock, servings, ranked, trend } = useMemo(
    () => reportCharts(materials, movements, material, from, to), [materials, movements, material, from, to]);
  const period = from ? fmtDateFull(from) + ' – ' + fmtDateFull(to) : 'All recorded orders';
  return <div className="report-charts mb-5 grid gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
    <Card title="Stock status" subtitle="Current levels against minimum quantities">
      <StockBreakdown stock={stock} />
    </Card>
    <Card title="Most ordered items" subtitle={period}>
      {!servings ? <p className="py-10 text-center text-sm text-adm-muted">No matching orders.</p> : <>
        <p className="mb-3 text-xs text-adm-muted"><b className="mr-1 text-xl text-adm-lime">{fmtNum(servings)}</b>
          {servings === 1 ? 'serving ordered' : 'servings ordered'}</p>
        <div className="max-h-64 overflow-y-auto"><HBarList items={ranked} accent /></div>
      </>}
    </Card>
    <Card className="lg:col-span-2 report-wide" title="Servings by order date" subtitle={period}>
      {!trend.length ? <p className="py-6 text-center text-sm text-adm-muted">No matching orders.</p> : <>
        <LineChart key={period + material} height={150} labels={trend.map(d => d.label)}
          series={[{ name:'Servings on days with orders', color:'var(--color-adm-lime)', values:trend.map(d => d.value) }]} />
        <details className="mt-2 text-xs text-adm-muted">
          <summary className="cursor-pointer">Daily figures</summary>
          {trend.map(d => <p key={d.date}>{fmtDateFull(d.date)} · {d.value}</p>)}
        </details>
      </>}
    </Card>
  </div>;
}

export function ActivityCharts({ charts }) {
  if (!charts.length) return null;
  return <div className="report-charts mb-5 grid gap-4 lg:grid-cols-2">
    {charts.map(({ title, items, format, line, unit }, index) => {
      const display = value => format === 'money' ? fmtLKR(value) : fmtNum(value) + (unit ? ' ' + unit : '');
      const wide = charts.length % 2 && index === charts.length - 1;
      const label = format === 'money' ? 'LKR' : 'Movement entries';
      return <Card key={title} title={title} className={wide ? 'lg:col-span-2 report-wide' : ''}>
        {line ? <>
          <LineChart key={items.map(i => i.label).join()} height={150} format={fmtNum}
            labels={items.map(i => fmtDate(i.label))}
            series={[{ name:label + ' on active dates', color:'var(--color-adm-lime)', values:items.map(i => i.value) }]} />
          <details className="mt-3 text-xs text-adm-muted">
            <summary className="cursor-pointer">Daily figures</summary>
            {items.map(i => <p key={i.label}>{fmtDateFull(i.label)} - {display(i.value)}</p>)}
          </details>
        </> : <div className="max-h-64 overflow-y-auto">
          <HBarList items={items} format={display} accent />
        </div>}
      </Card>;
    })}
  </div>;
}
