import StatCard from '../../../../components/StatCard';
import { cafeDashboardMetrics } from '../../models/dashboardModel';
import useCafeDashboard from '../../viewmodels/useCafeDashboard';

export default function CafeDashboardPage() {
  const { status, data, retry } = useCafeDashboard();

  return (
    <div className="space-y-5">
      <header>
        <h2 className="text-2xl font-bold tracking-tight md:text-3xl">Café Dashboard</h2>
        <p className="mt-1 text-sm text-adm-muted">Menu availability and category status.</p>
      </header>
      <section aria-label="Café catalogue metrics" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {cafeDashboardMetrics.map(([key, label]) => <StatCard key={key} label={label} value={data?.[key] ?? '—'} />)}
      </section>
      {status === 'loading' && <p role="status" className="text-sm text-adm-muted">Loading Café catalogue…</p>}
      {status === 'error' && (
        <div className="text-sm">
          <p role="alert">Could not load the Café catalogue.</p>
          <button type="button" onClick={retry} className="mt-2 min-h-9 font-semibold text-adm-lime hover:underline focus-visible:outline-2 focus-visible:outline-adm-lime">
            Retry catalogue
          </button>
        </div>
      )}
      {status === 'ready' && data.items === 0 && data.categories === 0 &&
        <p className="text-sm text-adm-muted">No menu items or categories to display yet.</p>}
      <section className="rounded-xl border border-adm-line bg-adm-card p-4">
        <h3 className="text-sm font-semibold">Orders, sales and inventory</h3>
        <p className="mt-1 text-sm text-adm-muted">Live metrics are unavailable. Order Management and Café Reports use demo data.</p>
      </section>
    </div>
  );
}
