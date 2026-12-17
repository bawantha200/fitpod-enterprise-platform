import { Link } from 'react-router-dom';
import { useStaffSession } from '../../auth/staffSessionContext';
import { canAccessStaffFeature, staffFeatures } from '../../staffMenu';
import { Card, PageHeader, StatCard } from '../inventory-management/views/components/ui';
import { useStaffCafeCatalogue } from './useStaffCafeCatalogue';

export default function StaffCafeOverviewPage() {
  const { session } = useStaffSession();
  const catalogue = useStaffCafeCatalogue();
  const itemsReady = catalogue.canReadItems && !catalogue.loading && !catalogue.loadError;
  const categoriesReady = catalogue.canReadCategories && !catalogue.loading && !catalogue.loadError;
  const destinations = staffFeatures.filter(feature => feature.group === 'cafe'
    && feature.id !== 'cafe-overview' && canAccessStaffFeature(feature, session?.permissions ?? []));
  const inStock = catalogue.items.filter(item => item.isAvailable).length;

  return (
    <section>
      <PageHeader eyebrow="Café operations" title="Café Overview" subtitle="Catalogue availability and Café workflows." />
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4" aria-label="Catalogue metrics">
        <StatCard label="Menu items" value={itemsReady ? catalogue.items.length : '—'} />
        <StatCard label="In stock" value={itemsReady ? inStock : '—'} />
        <StatCard label="Out of stock" value={itemsReady ? catalogue.items.length - inStock : '—'} />
        <StatCard label="Categories" value={categoriesReady ? catalogue.categories.length : '—'} />
      </div>
      {catalogue.loading && <p role="status" className="mt-3 text-sm text-adm-muted">Loading catalogue…</p>}
      {catalogue.loadError && <div className="mt-3"><p role="alert">{catalogue.loadError}</p><button type="button" className="text-adm-lime underline" onClick={catalogue.reload}>Retry catalogue</button></div>}
      {!catalogue.canReadItems && !catalogue.canReadCategories && <p className="mt-3 text-sm text-adm-muted">Catalogue metrics require menu or category read permission.</p>}
      {itemsReady && !catalogue.items.length && <p className="mt-3 text-sm text-adm-muted">There are no menu items to display.</p>}
      <div className="mt-4 grid gap-4 md:grid-cols-2">
        <Card title="Café operations">
          <ul className="flex flex-wrap gap-3">
            {destinations.map(feature => (
              <li key={feature.id}><Link className="text-sm text-adm-lime underline" to={feature.path}>{feature.label}</Link></li>
            ))}
          </ul>
        </Card>
        <Card title="Orders and sales">
          <p className="text-sm text-adm-muted">Order counts and sales metrics are unavailable until the Café orders API is connected.</p>
        </Card>
      </div>
    </section>
  );
}
