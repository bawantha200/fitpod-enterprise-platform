import { useCallback, useEffect, useState } from 'react';
import { staffRequest } from '../../../auth/staffApi';
import { Button } from '../views/components/ui';
import { useStaffSession } from '../../../auth/staffSessionContext';
import { staffEdits } from './useStaffEdits';
import { emptyInventory } from '../models/localInventory';
import { stockState } from '../models/inventoryHelpers';
import InventoryContext from './InventoryContext';

function SampleInventory({ page, session, children }) {
  const [sample, setSample] = useState(null);
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    staffRequest('/inventory/samples/' + page, { signal: controller.signal })
      .then(data => { if (!controller.signal.aborted) setSample(data); })
      .catch(err => {
        if (!controller.signal.aborted) setError(err.status === 403
          ? 'Your Staff account does not have access to this inventory.'
          : 'Could not load inventory.');
      });
    return () => controller.abort();
  }, [page, revision]);
  if (error) return <p role="alert">{error} <Button onClick={() => { setError(''); setRevision(n => n + 1); }}>Retry</Button></p>;
  if (!sample) return <p role="status">Loading inventory…</p>;
  return <SampleRecords setSample={setSample} page={page} sample={sample} session={session}>{children}</SampleRecords>;
}

export function SampleRecords({ sample, session, children, page, setSample }) {
  const [freshAccess, setFreshAccess] = useState(null);
  const current = freshAccess && freshAccess.id === session.id ? freshAccess : session;
  const { actions, can } = staffEdits(current, page, setSample);
  const refreshAdjustmentAccess = useCallback(async signal => {
    const access = await staffRequest('/auth/me', {signal});
    if (access.id !== session.id) throw new Error('Staff session changed');
    if (!signal.aborted) setFreshAccess(access);
  }, [session.id]);
  const value = {
    ...emptyInventory(), ...sample, available: true, actions,
    authorizeExport: () => staffRequest('/inventory/reports/export'),
    allowCafeOrders: session.permissions.includes('cafe.orders.read'),
    allowAdjustment: can('stock.adjust'),
    refreshAdjustmentAccess,
    allowMetadata: can('materials.create'),
    allowExport: sample.allowExport === true && session.permissions.includes('operations.inventory_reports.export') && session.permissions.includes('operations.inventory_reports.read'),
    alerts: sample.materials.filter(m => m.active && stockState(m) !== 'ok').map(material => ({
      id: material.id, kind: 'stock', state: stockState(material), material, acknowledged: false,
    })),
    activeMaterials: sample.materials.filter(m => m.active),
    categories: sample.categories ?? [...new Set([...sample.materials.map(m => m.category), ...emptyInventory().categories])],
    units: sample.units ?? [...new Set([...sample.materials.map(m => m.unit), 'g', 'ml', 'pcs'])],
    can,
  };
  return <InventoryContext.Provider value={value}>
    {children}
  </InventoryContext.Provider>;
}

export default function StaffInventoryProvider({ children, page }) {
  const { session } = useStaffSession();
  if (session?.id && page) {
    return <SampleInventory key={session.id + page} page={page} session={session}>{children}</SampleInventory>;
  }
  return (
    <InventoryContext.Provider value={{ ...emptyInventory(), available: false, activeMaterials: [], alerts: [], actions: {}, can: () => false }}>
      <p role="status">Inventory is offline. Sign in to access inventory.</p>
      {children}
    </InventoryContext.Provider>
  );
}
