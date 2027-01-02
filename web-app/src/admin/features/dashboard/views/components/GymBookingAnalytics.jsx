import { useState } from 'react';
import { CalendarDays, CircleCheck, Gauge, Wallet } from 'lucide-react';
import { formatDay } from '../../../booking-management/models/bookingDates';
import { bookingStates, previousComparison, totals, trendBuckets } from '../../models/gymDashboard';

export function DashboardResourceState({ resource, label }) {
  if (resource.status === 'loading') return <p role="status" className="text-sm text-adm-muted">{resource.data ? 'Refreshing' : 'Loading'} {label}…</p>;
  if (resource.status !== 'error') return null;
  return <div role="status" className="flex flex-wrap items-center gap-2 text-sm text-adm-muted">
    <span>{resource.data ? 'Showing an earlier snapshot. Refresh failed.' : `Unable to load ${label}.`}</span>
    <button type="button" className="gym-control" onClick={resource.retry}>Retry</button>
  </div>;
}

function Metric({ label, icon: Icon, value, description, loading }) {
  return <section className="gym-panel gym-metric">
    <h3 className="flex items-center justify-between gap-2 text-sm font-medium text-adm-muted">{label}<Icon size={17} aria-hidden="true" className="shrink-0" /></h3>
    {loading ? <div className="gym-skeleton mt-3 h-8 w-20" aria-hidden="true" />
      : <p className="mt-2 text-2xl font-bold tabular-nums">{value}</p>}
    <p className="mt-1 text-xs leading-relaxed text-adm-muted">{description}</p>
  </section>;
}

const labelRange = (start, end) => start === end ? formatDay(start) : `${formatDay(start)} – ${formatDay(end)}`;

function TrendChart({ series }) {
  const [selected, setSelected] = useState(null);
  const buckets = trendBuckets(series);
  const active = buckets.find(item => item.day === selected) ?? buckets.at(-1);
  const maximum = Math.max(1, ...buckets.flatMap(item => [item.current, item.previous]));
  return <>
    <div className="flex flex-wrap gap-4 text-xs text-adm-muted">
      <span><i className="gym-swatch gym-current" />Selected period</span>
      <span><i className="gym-swatch gym-previous" />Previous period</span>
    </div>
    <div className="mt-3 grid grid-cols-[auto_minmax(0,1fr)] gap-2">
      <div aria-hidden="true" className="flex flex-col justify-between text-right text-xs text-adm-muted tabular-nums"><span>{maximum}</span><span>0</span></div>
      <div className="gym-chart" style={{ '--gym-bars': buckets.length }}>
        {buckets.map(bucket => {
          const label = `${labelRange(bucket.day, bucket.end)}: ${bucket.current} bookings. Previous ${labelRange(bucket.previousDay, bucket.previousEnd)}: ${bucket.previous}.`;
          return <button key={bucket.day} type="button" className="gym-bar-pair" aria-label={label} title={label}
            onFocus={() => setSelected(bucket.day)} onPointerEnter={() => setSelected(bucket.day)} onClick={() => setSelected(bucket.day)}>
            <span className="gym-current" style={{ height: `${100 * bucket.current / maximum}%` }} />
            <span className="gym-previous" style={{ height: `${100 * bucket.previous / maximum}%` }} />
          </button>;
        })}
      </div>
    </div>
    {buckets.length > 1 && <div className="mt-1 flex justify-between gap-2 pl-4 text-xs text-adm-muted" aria-hidden="true">
      <span>{formatDay(buckets[0].day)}</span><span>{formatDay(buckets.at(-1).end)}</span>
    </div>}
    <p className="mt-3 text-sm text-adm-muted tabular-nums">{labelRange(active.day, active.end)} · {active.current} bookings · Previous: {active.previous}</p>
    <p className="mt-1 text-xs text-adm-muted">{series.length > 35 ? '7-day groups' : 'Daily counts'} by scheduled start in Colombo. Each bar pair can be focused for its values.</p>
  </>;
}

function StatusBreakdown({ statuses, total }) {
  const entries = [...new Set([...Object.keys(bookingStates), ...Object.keys(statuses)])].map(status => ({
    status, value: statuses[status] ?? 0, label: bookingStates[status]?.[0] ?? status, color: bookingStates[status]?.[1] ?? '#999',
  }));
  let offset = 0;
  const stops = entries.filter(entry => entry.value > 0).map(({ value, color }) => {
    const start = offset;
    offset += value;
    return `${color} ${100 * start / total}% ${100 * offset / total}%`;
  });
  return <div className="grid items-center gap-4 sm:grid-cols-[auto_minmax(0,1fr)]">
    <div aria-hidden="true" className="gym-donut" style={{ backgroundImage: total && stops.length > 1 ? `conic-gradient(${stops.join(',')})` : undefined,
      backgroundColor: stops.length === 1 ? entries.find(entry => entry.value).color : 'var(--color-adm-line)' }}>
      <span>{total}</span>
    </div>
    <ul className="min-w-0 space-y-2 text-sm">
      {entries.map(entry => <li key={entry.status} className="flex justify-between gap-2">
        <span className="wrap-anywhere"><i className="gym-swatch" style={{ backgroundColor: entry.color }} />{entry.label}</span>
        <span className="shrink-0 text-adm-muted tabular-nums">{entry.value} · {total ? Math.round(100 * entry.value / total) : 0}%</span>
      </li>)}
    </ul>
  </div>;
}

export default function GymBookingAnalytics({ resource, canReadPayments }) {
  const [mode, setMode] = useState('bookings');
  const data = resource.data;
  const result = data ? totals(data.series) : null;
  const loading = !data && resource.status === 'loading';
  return <>
    <DashboardResourceState resource={resource} label="booking metrics" />
    <div className="gym-metrics">
      <Metric label="Total Bookings" icon={CalendarDays} loading={loading} value={result?.current ?? '—'}
        description={result ? previousComparison(result.current, result.previous) : 'By scheduled session start.'} />
      {canReadPayments && <Metric label="Booking Revenue" icon={Wallet} value="Unavailable"
        description="Period-wide net collections and reversals are not yet verified." />}
      <Metric label="Pod Utilization" icon={Gauge} value="Unavailable"
        description="Historical bookable hours and maintenance coverage are incomplete." />
      <Metric label="Completed Sessions" icon={CircleCheck} loading={loading} value={result?.completed ?? '—'}
        description={result ? previousComparison(result.completed, result.previousCompleted) : 'Bookings with Completed status.'} />
    </div>
    <div className="gym-paired">
      <section className="gym-panel min-w-0">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <h3 className="gym-title">{canReadPayments ? 'Booking & revenue trend' : 'Booking trend'}</h3>
          {canReadPayments && <div role="group" aria-label="Trend metric" className="flex gap-1">
            {['bookings', 'revenue'].map(key => <button key={key} className="gym-control capitalize" type="button"
              aria-pressed={mode === key} onClick={() => setMode(key)}>{key}</button>)}
          </div>}
        </div>
        {mode === 'revenue' && canReadPayments ? <p className="gym-chart-empty">Net gym booking revenue is unavailable pending ledger verification.</p>
          : data && (result.current || result.previous) ? <TrendChart series={data.series} />
            : loading ? <div className="gym-skeleton gym-chart-empty" aria-hidden="true" />
              : <p className="gym-chart-empty">{data ? 'No bookings in either period.' : 'Booking trend unavailable.'}</p>}
        {data && <p className="mt-3 text-xs text-adm-muted">Previous period: {labelRange(data.previousFrom, data.previousTo)}</p>}
      </section>
      <section className="gym-panel min-w-0">
        <h3 className="gym-title mb-4">Booking status</h3>
        {result?.current > 0 ? <StatusBreakdown statuses={data.statuses} total={result.current} />
          : loading ? <div className="gym-skeleton gym-chart-empty" aria-hidden="true" />
            : <p className="gym-chart-empty">{data ? 'No bookings in this period.' : 'Booking breakdown unavailable.'}</p>}
      </section>
    </div>
  </>;
}
