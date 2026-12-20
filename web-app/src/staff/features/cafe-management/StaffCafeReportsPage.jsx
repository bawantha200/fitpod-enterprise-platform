import { useState } from 'react';
import { Download } from 'lucide-react';
import { ORDER_SOURCE_FILTERS } from '../../../shared/models/cafe/cafeOrderFilters';
import { Button, Card, Field, PageHeader, Segmented, StatCard, Table, inputCls } from '../inventory-management/views/components/ui';
import { useStaffCafeCatalogue } from './useStaffCafeCatalogue';

const periods = [
  { value: 'day', label: 'Daily' },
  { value: 'week', label: 'Weekly' },
  { value: 'month', label: 'Monthly' },
  { value: 'custom', label: 'Custom range' },
];
const columns = [
  { key: 'item', header: 'Menu item' },
  { key: 'category', header: 'Category' },
  { key: 'orders', header: 'Orders', align: 'right' },
  { key: 'sales', header: 'Sales', align: 'right' },
];

export default function StaffCafeReportsPage() {
  const [period, setPeriod] = useState('day');
  const catalogue = useStaffCafeCatalogue({ items: false });
  return (
    <section>
      <PageHeader eyebrow="Café operations" title="Café Reports" subtitle="Review Café orders and sales by period."
        actions={<Button icon={Download} disabled>Download CSV</Button>} />
      <Card title="Report settings" className="mb-4">
        <Segmented label="Report period" value={period} onChange={setPeriod} options={periods} />
        <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {period === 'custom' ? (
            <>
              <Field label="From"><input className={inputCls} type="date" /></Field>
              <Field label="To"><input className={inputCls} type="date" /></Field>
            </>
          ) : <Field label={period === 'week' ? 'Any date in the week' : period === 'month' ? 'Month' : 'Date'}>
            <input key={period} className={inputCls} type={period === 'month' ? 'month' : 'date'} />
          </Field>}
          <Field label="Category">
            <select className={inputCls} disabled={!catalogue.canReadCategories || catalogue.loading || Boolean(catalogue.loadError)}>
              <option value="">All categories</option>
              {catalogue.categories.map(category => <option key={category.id} value={category.id}>{category.name}</option>)}
            </select>
          </Field>
          <Field label="Order type">
            <select className={inputCls}>{ORDER_SOURCE_FILTERS.map(source => <option key={source.key} value={source.key}>{source.label}</option>)}</select>
          </Field>
        </div>
        {catalogue.loading && <p role="status" className="mt-3 text-sm text-adm-muted">Loading categories…</p>}
        {catalogue.loadError && <div className="mt-3"><p role="alert">{catalogue.loadError}</p><Button onClick={catalogue.reload}>Retry categories</Button></div>}
        {!catalogue.canReadCategories && <p className="mt-3 text-sm text-adm-muted">Category filtering requires category read permission.</p>}
      </Card>
      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        {['Total orders', 'Completed orders', 'Total sales', 'Average order value'].map(label => (
          <StatCard key={label} label={label} value="—" />
        ))}
      </div>
      <Card title="Sales by item" flush>
        <Table columns={columns} rows={[]} empty="Café reporting data is unavailable." />
      </Card>
    </section>
  );
}
