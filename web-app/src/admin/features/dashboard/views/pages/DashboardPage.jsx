import StatCard from '../../../../components/StatCard';
import BookingNotice from '../../../booking-management/views/components/BookingNotice';
import { gymDashboardMetrics } from '../../models/dashboardModel';
import useDashboard from '../../viewmodels/useDashboard';

export default function GymDashboardPage() {
  const summary = useDashboard();

  return (
    <div className="space-y-5">
      <header>
        <h2 className="text-2xl font-bold tracking-tight md:text-3xl">Gym Dashboard</h2>
        <p className="mt-1 text-sm text-adm-muted">Booking activity across FitPod gym pods.</p>
      </header>
      <section aria-label="Gym booking metrics" className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">
        {gymDashboardMetrics.map(([key, label]) => <StatCard key={key} label={label} value={summary.data?.[key] ?? '—'} />)}
      </section>
      <BookingNotice resource={summary} label="booking summary" />
      {summary.status === 'ready' && Number(summary.data.total) === 0 &&
        <p className="text-sm text-adm-muted">No bookings to display yet.</p>}
    </div>
  );
}
