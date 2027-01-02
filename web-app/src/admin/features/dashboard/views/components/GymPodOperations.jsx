import { useState } from 'react';
import { Link } from 'react-router-dom';
import useBookingResource from '../../../booking-management/viewmodels/useBookingResource';
import { formatTime, localTimestamp } from '../../../booking-management/models/bookingDates';
import { DashboardResourceState } from './GymBookingAnalytics';

const periodLabels = {
  individual: 'Reserved', group: 'Reserved group', completed: 'Completed', cleaning: 'Cleaning',
  buffer: 'Changeover', available: 'Bookable', blocked: 'Unavailable', hold: 'Temporary hold',
  unavailable: 'Unavailable', closed: 'Closed', past: 'Elapsed', unknown: 'Unknown',
};

function Timeline({ calendar }) {
  const day = calendar.days[0];
  if (!day) return <p className="text-sm text-adm-muted">No timetable is available for today.</p>;
  const start = localTimestamp(day.date);
  const hour = 3_600_000;
  const fraction = value => (Date.parse(value) - start) / (24 * hour) * 100;
  const marker = fraction(calendar.asOf);
  const periods = day.timetable.periods.filter(period => period.kind !== 'cancelled');
  const kinds = [...new Set(periods.map(period => period.kind))];
  const next = day.events.find(event => event.status === 'CONFIRMED' && Date.parse(event.sessionStart) > Date.parse(calendar.asOf));
  return <div className="space-y-3">
    <p className="text-sm"><strong>{calendar.pod.name}</strong> · {calendar.pod.status === 'OCCUPIED' ? 'Marked unavailable' : calendar.pod.status.replaceAll('_', ' ').toLowerCase()}</p>
    <p className="text-xs text-adm-muted">
      {day.operatingHours.length ? day.operatingHours.map(({ openTime, closeTime }) => `${openTime.slice(0, 5)}–${closeTime.slice(0, 5)}`).join(', ') : 'No published operating hours for today'}
      {' · '}{day.timetable.confirmedCount} confirmed · {day.events.filter(event => event.status === 'COMPLETED').length} completed
    </p>
    <div className="gym-timeline" aria-hidden="true">
      {periods.map((period, index) => <span key={index} className={`gym-period gym-period-${period.kind}`}
        title={`${periodLabels[period.kind]} · ${formatTime(period.startTime)}–${formatTime(period.endTime)}`}
        style={{ left: `${fraction(period.startTime)}%`, width: `${fraction(period.endTime) - fraction(period.startTime)}%` }} />)}
      {marker >= 0 && marker < 100 && <i className="gym-now" style={{ left: `${marker}%` }} />}
    </div>
    <div className="flex justify-between text-xs tabular-nums text-adm-muted" aria-hidden="true"><span>00:00</span><span>12:00</span><span>24:00</span></div>
    <ul className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-adm-muted" aria-label="Schedule legend">
      {kinds.map(kind => <li key={kind}><i aria-hidden="true" className={`gym-swatch gym-period-${kind}`} />{periodLabels[kind] ?? kind}</li>)}
    </ul>
    <p className="text-xs text-adm-muted">{day.timetable.availableMinutes == null ? 'Bookable time unavailable'
      : `${day.timetable.availableMinutes} minutes covered by currently bookable slots`}{next ? ` · Next confirmed: ${formatTime(next.sessionStart)}` : ' · No upcoming confirmed booking today'}</p>
    <details className="text-xs">
      <summary className="cursor-pointer font-medium">Schedule details</summary>
      <ul className="mt-2 max-h-44 space-y-1 overflow-auto">
        {periods.map((period, index) => <li key={index}>{formatTime(period.startTime)}–{formatTime(period.endTime)} · {periodLabels[period.kind] ?? period.kind}</li>)}
      </ul>
    </details>
  </div>;
}

export default function GymPodOperations({ api, today, enabled, canReadBookings, links, refresh }) {
  const [selected, setSelected] = useState('');
  const [seenRefresh, setSeenRefresh] = useState(refresh);
  const pods = useBookingResource(api.pods, enabled ? {} : null, 0, { retainOnRefresh: true });
  const podList = pods.data ?? [];
  const podId = podList.find(pod => pod.id === selected)?.id ?? podList[0]?.id;
  const timetable = useBookingResource(api.calendar, podId && canReadBookings ? { podId, date: today, view: 'day' } : null, 0, { retainOnRefresh: true });
  if (refresh !== seenRefresh) {
    setSeenRefresh(refresh);
    if (enabled) {
      pods.retry();
      if (podId && canReadBookings) timetable.retry();
    }
  }
  if (!enabled) return null;
  const maintenance = podList.filter(pod => pod.status === 'MAINTENANCE');
  return <div className="gym-paired">
    <section className="gym-panel min-w-0 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div><h3 className="gym-title">Today’s pod operations</h3><p className="text-xs text-adm-muted">{today} · Asia/Colombo</p></div>
        {podList.length > 1 && <label className="text-xs">Pod <select className="gym-control" value={podId} onChange={event => setSelected(event.target.value)}>
          {podList.map(pod => <option key={pod.id} value={pod.id}>{pod.name}</option>)}
        </select></label>}
      </div>
      <DashboardResourceState resource={pods} label="pod list" />
      <DashboardResourceState resource={timetable} label="today’s schedule" />
      {(!pods.data && pods.status === 'loading' || !timetable.data && timetable.status === 'loading') &&
        <div className="gym-skeleton h-24" aria-hidden="true" />}
      {pods.status === 'ready' && !podId && <p className="text-sm text-adm-muted">No gym pods are configured.</p>}
      {timetable.data && <Timeline calendar={timetable.data} />}
      {links.bookings && <Link className="gym-link text-sm" to="/admin/bookings?view=schedule">Open booking schedule</Link>}
    </section>
    <section className="gym-panel min-w-0 space-y-3">
      <h3 className="gym-title">Needs attention</h3>
      {!pods.data ? <p className="text-sm text-adm-muted">Pod status {pods.status === 'loading' ? 'is loading.' : 'is unavailable.'}</p>
        : maintenance.length ? <ul className="space-y-3 text-sm">
          {maintenance.slice(0, 4).map(pod => <li key={pod.id} className="wrap-anywhere"><strong>{pod.name}</strong><p className="text-adm-muted">In maintenance · review before reopening.</p></li>)}
          {maintenance.length > 4 && <li className="text-adm-muted">+{maintenance.length - 4} additional pods in maintenance</li>}
        </ul> : <p className="text-sm text-adm-muted">No pods are currently marked for maintenance.</p>}
      {links.pods && <Link className="gym-link text-sm" to="/admin/pods">Open Pod Management</Link>}
    </section>
  </div>;
}
