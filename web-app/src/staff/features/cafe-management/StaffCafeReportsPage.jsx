import { Download, RefreshCw } from 'lucide-react';
import { formatCurrency } from '../../../shared/utils/formatCurrency.js';
import { Button, Card, Field, PageHeader, StatCard, Table, inputCls } from '../inventory-management/views/components/ui';
import useStaffCafeReport from './viewmodels/useStaffCafeReport.js';
import { downloadCafeReportCsv, getCafeReportViewState } from './models/cafeStaffReport.js';

const orderTypes = [
  { value: 'all', label: 'All order types' },
  { value: 'PRE_ORDER', label: 'Customer pre-orders' },
  { value: 'WALK_IN', label: 'Walk-in orders' },
];

const itemColumns = [
  { key: 'name', header: 'Menu item' },
  { key: 'category', header: 'Category' },
  { key: 'quantity', header: 'Quantity', align: 'right' },
  { key: 'lineValueBeforeOrderDiscounts', header: 'Line value before discounts', align: 'right', render: (item) => formatCurrency(item.lineValueBeforeOrderDiscounts) },
];

export default function StaffCafeReportsPage() {
  const reportVm = useStaffCafeReport();
  const viewState = getCafeReportViewState(reportVm);
  const report = reportVm.report;
  const summary = report?.summary;

  return (
    <section className="space-y-5">
      <PageHeader eyebrow="Café operations" title="Café Reports"
        subtitle="Saved Café order totals and completed item summaries. Payment settlement data is not included."
        actions={(
          <>
            <Button icon={RefreshCw} onClick={reportVm.reload} disabled={!reportVm.available || reportVm.loading}>Refresh report</Button>
            <Button variant="primary" icon={Download} onClick={() => downloadCafeReportCsv(report)} disabled={!report || reportVm.loading || viewState === 'error'}>Download CSV</Button>
          </>
        )} />

      <p className="rounded-xl border border-adm-line bg-adm-card px-4 py-3 text-sm text-adm-muted">
        Reporting period is based on order creation date. Completed sales include only orders currently marked COMPLETED within the selected order-created period.
      </p>

      <Card title="Report settings" subtitle="Dates are interpreted in the selected time zone; both dates are included.">
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <Field label="From date">
            <input className={inputCls} type="date" value={reportVm.from} onChange={(event) => reportVm.setFrom(event.target.value)} />
          </Field>
          <Field label="To date">
            <input className={inputCls} type="date" value={reportVm.to} onChange={(event) => reportVm.setTo(event.target.value)} />
          </Field>
          <Field label="Order type">
            <select className={inputCls} value={reportVm.orderType} onChange={(event) => reportVm.setOrderType(event.target.value)}>
              {orderTypes.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
            </select>
          </Field>
          <Field label="Time zone" hint="Used to include local calendar days accurately.">
            <input className={inputCls} value={reportVm.timeZone} readOnly aria-label="Report time zone" />
          </Field>
        </div>
      </Card>

      {viewState === 'unavailable' && <p role="alert" className="rounded-xl border border-adm-line bg-adm-card p-4 text-sm text-adm-red">Café reports require the operations.cafe_reports.read permission.</p>}
      {viewState === 'loading' && <p role="status" className="rounded-xl border border-adm-line bg-adm-card p-4 text-sm text-adm-muted">Loading Café report…</p>}
      {viewState === 'error' && (
        <div className="rounded-xl border border-adm-line bg-adm-card p-4" role="alert">
          <p className="text-sm text-adm-red">{reportVm.error || 'The Café report response was invalid. Please retry.'}</p>
          {!reportVm.validationError && <Button className="mt-3" onClick={reportVm.reload}>Retry report</Button>}
        </div>
      )}

      {report && (viewState === 'ready' || viewState === 'empty') && (
        <>
          <div className="grid grid-cols-2 gap-3 xl:grid-cols-4" aria-label="Café report summary">
            <StatCard label="Orders placed" value={summary.ordersPlaced.toLocaleString()} note="All statuses in the selected period" tone="muted" />
            <StatCard label="Completed orders" value={summary.completedOrders.toLocaleString()} note="Status is COMPLETED" />
            <StatCard label="Completed sales" value={formatCurrency(summary.completedSales)} note="Saved order totals; not payment settlements" />
            <StatCard label="Average completed order" value={formatCurrency(summary.averageCompletedOrderValue)} note="Completed order totals ÷ completed orders" />
          </div>

          <Card title="Order status counts" subtitle="Rejected and cancelled orders are counted, but excluded from completed sales.">
            <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-5">
              {[
                ['Pending', summary.pendingOrders], ['In progress', summary.inProgressOrders],
                ['Completed', summary.completedOrders], ['Rejected', summary.rejectedOrders],
                ['Cancelled', summary.cancelledOrders],
              ].map(([label, count]) => (
                <div key={label} className="rounded-lg border border-adm-line bg-adm-side p-3">
                  <dt className="text-xs text-adm-muted">{label}</dt><dd className="mt-1 text-lg font-bold">{count.toLocaleString()}</dd>
                </div>
              ))}
            </dl>
          </Card>

          <Card title="Most ordered items" subtitle="Completed orders only. Item line values are pre-discount snapshots and are not net sales.">
            {viewState === 'empty' ? (
              <p className="py-8 text-center text-sm text-adm-muted">No Café orders were found for this date range.</p>
            ) : (
              <Table columns={itemColumns} rows={report.topItems} empty="No completed order items were found for this period." />
            )}
          </Card>
          <p className="text-xs text-adm-muted">Generated {new Date(report.generatedAt).toLocaleString()} · {report.period.from} through {report.period.to} ({report.period.timeZone})</p>
        </>
      )}
    </section>
  );
}
