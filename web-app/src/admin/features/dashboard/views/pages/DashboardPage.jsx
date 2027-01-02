import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAdminSession } from '../../../../auth/adminSessionContext';
import { canOpenAdminPath, hasAdminPermission } from '../../../../auth/adminPermissions';
import { dateKey, formatTimestamp } from '../../../booking-management/models/bookingDates';
import { createAdminBookingApi } from '../../../booking-management/services/adminBookingApi';
import useBookingResource from '../../../booking-management/viewmodels/useBookingResource';
import { createAdminPodApi } from '../../../pod-management/services/podService';
import { bookingStates, dashboardRange } from '../../models/gymDashboard';
import GymBookingAnalytics, { DashboardResourceState } from '../components/GymBookingAnalytics';
import GymPodOperations from '../components/GymPodOperations';
import './gymDashboard.css';

const presets = [['1', 'Today'], ['7', 'Last 7 days'], ['30', 'Last 30 days'], ['90', 'Last 90 days'], ['custom', 'Custom range']];

function RecentCell({ label, children, className = '' }) {
  return <td role="cell" className={'px-2 py-2 ' + className}>
    <span aria-hidden="true" className="gym-mobile-cell-label">{label}</span>
    <div className="min-w-0 wrap-anywhere">{children}</div>
  </td>;
}

function RecentBookings({ api, range, canOpenBookings, refresh }) {
  const [status, setStatus] = useState('');
  const [seenRefresh, setSeenRefresh] = useState(refresh);
  const recent = useBookingResource(api.recent, range ? { ...range, ...(status ? { status } : {}) } : null, 0, { retainOnRefresh: true });
  if (refresh !== seenRefresh) {
    setSeenRefresh(refresh);
    if (range) recent.retry();
  }
  return <section className="gym-panel min-w-0 space-y-4">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div><h3 className="gym-title">Recent bookings</h3><p className="text-xs text-adm-muted">Latest 6 by creation time within the selected session dates.</p></div>
      <div className="flex flex-wrap items-center gap-3">
        <label className="text-xs">Status <select className="gym-control" value={status} onChange={event => setStatus(event.target.value)}>
          <option value="">All statuses</option>
          {Object.entries(bookingStates).map(([value, [label]]) => <option key={value} value={value}>{label}</option>)}
        </select></label>
        {canOpenBookings && <Link className="gym-link text-sm" to="/admin/bookings">View all bookings</Link>}
      </div>
    </div>
    <DashboardResourceState resource={recent} label="recent bookings" />
    {recent.status === 'loading' && !recent.data && <div aria-hidden="true" className="space-y-2">
      {[0, 1, 2].map(row => <div key={row} className="gym-skeleton h-8" />)}
    </div>}
    {recent.data?.length ? <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Recent bookings table">
      <table role="table" className="gym-recent-table w-full text-left text-sm">
        <thead role="rowgroup" className="text-adm-muted"><tr role="row">{['Reference', 'Customer', 'Pod', 'Session start', 'Status', ...(canOpenBookings ? ['Action'] : [])]
          .map(label => <th role="columnheader" scope="col" className="px-2 py-2" key={label}>{label}</th>)}</tr></thead>
        <tbody role="rowgroup">{recent.data.map(row => <tr role="row" className="border-t border-adm-line" key={row.id}>
          <RecentCell label="Reference"><span className="font-mono" title={row.id}>{row.id.slice(0, 8)}</span></RecentCell>
          <RecentCell label="Customer">{row.customerName ?? 'Unavailable'}</RecentCell>
          <RecentCell label="Pod">{row.podName ?? 'Unavailable'}</RecentCell>
          <RecentCell label="Session start" className="tabular-nums">{formatTimestamp(row.sessionStart, { milliseconds: false })}</RecentCell>
          <RecentCell label="Status">{bookingStates[row.status]?.[0] ?? row.status}</RecentCell>
          {canOpenBookings && <RecentCell label="Action"><Link className="gym-link" aria-label={`View booking ${row.id.slice(0, 8)}`}
            to={`/admin/bookings?view=schedule&bookingId=${encodeURIComponent(row.id)}`}>View</Link></RecentCell>}
        </tr>)}</tbody>
      </table>
    </div> : recent.status === 'ready' && <p className="text-sm text-adm-muted">{status ? 'No bookings match this status.' : 'No bookings in this period.'}</p>}
  </section>;
}

export default function GymDashboardPage() {
  const { session, snapshot: { user } } = useAdminSession();
  const [today, setToday] = useState(() => dateKey(new Date()));
  const [preset, setPreset] = useState('30');
  const [custom, setCustom] = useState({ from: '', to: '' });
  const [refresh, setRefresh] = useState(0);
  const canReadBookings = hasAdminPermission(user, 'bookings.read');
  const range = dashboardRange(preset, today, custom);
  useEffect(() => {
    const update = () => setToday(dateKey(new Date()));
    const timer = setInterval(update, 60_000);
    window.addEventListener('focus', update);
    return () => { clearInterval(timer); window.removeEventListener('focus', update); };
  }, []);
  const api = useMemo(() => {
    const bookingApi = createAdminBookingApi(session.request);
    const podApi = createAdminPodApi(session.request);
    async function read(path, params, signal) {
      const { data } = await session.request({ path, params, signal });
      if (data?.success !== true || data.data == null) throw new Error('Dashboard data unavailable.');
      return data.data;
    }
    return {
      calendar: bookingApi.calendar,
      analytics: (params, signal) => read('/bookings/dashboard', params, signal),
      recent: (params, signal) => read('/bookings/dashboard/recent', params, signal),
      pods: (_, signal) => podApi.listPods(signal),
    };
  }, [session]);
  const analytics = useBookingResource(api.analytics, canReadBookings ? range : null, 0, { retainOnRefresh: true });
  const links = { bookings: canOpenAdminPath(user, '/admin/bookings'), pods: canOpenAdminPath(user, '/admin/pods') };

  return (
    <div className="gym-dashboard min-w-0 space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold tracking-tight">Gym Dashboard</h2>
          <p className="mt-1 text-sm text-adm-muted">Monitor your bookings, revenue and pod operations.</p>
          <p className="mt-1 text-xs text-adm-muted">{range ? `${range.from} to ${range.to} · scheduled start · Asia/Colombo` : 'Select a valid reporting period.'}</p>
          {analytics.data?.asOf && <p className="text-xs text-adm-muted">Booking data as of {formatTimestamp(analytics.data.asOf, { milliseconds: false })}</p>}
        </div>
        {canReadBookings && <div className="flex flex-wrap items-end gap-2">
          <label className="grid gap-1 text-xs">Reporting period
            <select className="gym-control" value={preset} onChange={event => setPreset(event.target.value)}>
              {presets.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </label>
          {preset === 'custom' && ['from', 'to'].map(field => <label key={field} className="grid gap-1 text-xs capitalize">{field}
            <input className="gym-control" type="date" min="2000-01-01" max={today} value={custom[field]}
              onChange={event => setCustom(values => ({ ...values, [field]: event.target.value }))} />
          </label>)}
          <button type="button" className="gym-control" disabled={!range || analytics.status === 'loading'}
            onClick={() => { analytics.retry(); setRefresh(value => value + 1); }}>Refresh</button>
        </div>}
      </header>
      {canReadBookings && !range && <p role="status" className="text-sm text-adm-muted">Choose both dates in order, ending no later than today, for a maximum of 90 days.</p>}
      {canReadBookings && <GymBookingAnalytics resource={analytics} canReadPayments={hasAdminPermission(user, 'payments.read')} />}
      <GymPodOperations api={api} today={today} enabled={hasAdminPermission(user, 'pods.read')} canReadBookings={canReadBookings} links={links} refresh={refresh} />
      {canReadBookings && <RecentBookings api={api} range={range} canOpenBookings={links.bookings} refresh={refresh} />}
    </div>
  );
}
