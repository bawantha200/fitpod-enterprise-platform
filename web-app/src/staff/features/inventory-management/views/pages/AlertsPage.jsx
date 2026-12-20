import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Check } from 'lucide-react';
import useInventory from '../../viewmodels/useInventory';
import { BASE_PATH } from '../../config/moduleConfig';
import { daysUntil, fmtDateFull, fmtNum } from '../../models/inventoryHelpers';
import { Badge, Button, Card, EmptyState, Field, PageHeader, Segmented, Table, inputCls } from '../components/ui';

function Thresholds() {
  const { activeMaterials, settings, actions, available } = useInventory();
  const [draft, setDraft] = useState({});
  const val = (m) => draft[m.id] ?? m.minStock;
  const invalid = (m) => draft[m.id] !== undefined && (draft[m.id] === '' || Number(draft[m.id]) < 0);
  const changed = Object.keys(draft).filter((id) => String(draft[id]) !== String(activeMaterials.find((m) => m.id === id)?.minStock));
  const anyInvalid = activeMaterials.some(invalid);

  return (
    <div className="grid gap-4 lg:grid-cols-4">
      <Card className="self-start" title="Expiry warning" subtitle="Flag stock this many days before it expires">
        <Field label="Warn me">
          <select className={inputCls} value={settings.expiryWarnDays} disabled={!available} onChange={(e) => actions.setExpiryWarnDays(e.target.value)}>
            <option value="">Unavailable</option>
            {[3, 5, 7, 10, 14].map((d) => <option key={d} value={d}>{d} days before</option>)}
          </select>
        </Field>
      </Card>
      <Card className="lg:col-span-3" flush title="Minimum stock levels" subtitle="An alert is raised when stock reaches the level, or goes below it."
        action={<Button variant="primary" size="sm" disabled={!available || !changed.length || anyInvalid} onClick={() => { actions.saveMinLevels(draft); setDraft({}); }}>Save {changed.length ? `${changed.length} change${changed.length === 1 ? '' : 's'}` : 'changes'}</Button>}>
        <Table
          rows={activeMaterials}
          columns={[
            { key: 'n', header: 'Material', render: (m) => <span className="font-semibold">{m.name}</span> },
            { key: 's', header: 'In stock', align: 'right', render: (m) => `${fmtNum(m.stock)} ${m.unit}` },
            {
              key: 'min', header: 'Minimum level',
              render: (m) => (
                <div className="flex items-center gap-2">
                  <input aria-label={`Minimum for ${m.name}`} type="number" min="0" className={`${inputCls} w-28 py-1.5 ${invalid(m) ? 'border-adm-red' : ''}`} value={val(m)} onChange={(e) => setDraft({ ...draft, [m.id]: e.target.value })} />
                  <span className="text-xs text-adm-muted">{m.unit}</span>
                </div>
              ),
            },
          ]}
        />
      </Card>
    </div>
  );
}

export default function AlertsPage() {
  const navigate = useNavigate();
  const { alerts, settings, actions, available } = useInventory();
  const [tab, setTab] = useState('stock');
  const go = (p, state) => navigate(`${BASE_PATH}/${p}`, { state });

  const stock = alerts.filter((a) => a.kind === 'stock').sort((a, b) => (a.state === 'out' ? -1 : 1) - (b.state === 'out' ? -1 : 1));
  const expiry = alerts.filter((a) => a.kind === 'expiry').sort((a, b) => daysUntil(a.material.expiry) - daysUntil(b.material.expiry));
  const list = tab === 'stock' ? stock : expiry;
  const unack = list.filter((a) => !a.acknowledged);

  return (
    <div>
      <PageHeader eyebrow="Inventory" title="Alerts & expiry" subtitle="Low stock and expiring ingredients, so nothing runs out or goes to waste."
        actions={tab !== 'thresholds' && <Button icon={Check} disabled={!available || !unack.length} onClick={() => actions.acknowledge(unack.map((a) => a.id))}>Acknowledge all</Button>} />
      <div className="mb-4">
        <Segmented label="Alert views" value={tab} onChange={setTab} options={[{ value: 'stock', label: `Low stock (${stock.length})` }, { value: 'expiry', label: `Expiry (${expiry.length})` }, { value: 'thresholds', label: 'Settings' }]} />
      </div>

      {tab === 'thresholds' ? <Thresholds /> : (
        <Card flush className="overflow-hidden">
          {list.length === 0 ? (
            <EmptyState title={!available ? 'Alert data is unavailable' : tab === 'stock' ? 'No low stock' : 'Nothing expiring'} hint={!available ? undefined : tab === 'stock' ? 'Every material is above its minimum level.' : `Nothing expires within ${settings.expiryWarnDays} days.`} />
          ) : tab === 'stock' ? (
            <Table
              rows={list}
              columns={[
                { key: 'n', header: 'Material', render: (a) => <div><p className="font-semibold">{a.material.name}</p><p className="text-[11px] text-adm-muted">{a.material.supplier}</p></div> },
                { key: 's', header: 'In stock', align: 'right', render: (a) => `${fmtNum(a.material.stock)} ${a.material.unit}` },
                { key: 'm', header: 'Minimum', align: 'right', render: (a) => `${fmtNum(a.material.minStock)} ${a.material.unit}` },
                { key: 'sg', header: 'Suggested order', align: 'right', render: (a) => `${fmtNum(Math.max(a.material.minStock * 2 - a.material.stock, 0))} ${a.material.unit}` },
                { key: 'st', header: 'Status', render: (a) => (a.acknowledged ? <Badge>Acknowledged</Badge> : <Badge tone={a.state === 'out' ? 'red' : 'amber'}>{a.state === 'out' ? 'Out of stock' : 'Low stock'}</Badge>) },
                { key: 'a', header: '', align: 'right', render: (a) => (
                  <div className="flex justify-end gap-2">
                    {!a.acknowledged && <Button size="sm" variant="quiet" disabled={!available} onClick={() => actions.acknowledge([a.id])}>Acknowledge</Button>}
                    <Button size="sm" variant="primary" onClick={() => go('purchases', { open: true, materialId: a.material.id })}>Restock</Button>
                  </div>
                ) },
              ]}
            />
          ) : (
            <Table
              rows={list}
              columns={[
                { key: 'n', header: 'Material', render: (a) => <span className="font-semibold">{a.material.name}</span> },
                { key: 's', header: 'In stock', align: 'right', render: (a) => `${fmtNum(a.material.stock)} ${a.material.unit}` },
                { key: 'e', header: 'Expiry date', render: (a) => fmtDateFull(a.material.expiry) },
                { key: 'd', header: 'Time left', render: (a) => { const d = daysUntil(a.material.expiry); return d < 0 ? `Expired ${-d} day${d === -1 ? '' : 's'} ago` : d === 0 ? 'Expires today' : `${d} day${d === 1 ? '' : 's'}`; } },
                { key: 'st', header: 'Status', render: (a) => (a.acknowledged ? <Badge>Acknowledged</Badge> : <Badge tone={a.state === 'expired' ? 'red' : 'amber'}>{a.state === 'expired' ? 'Expired' : 'Near expiry'}</Badge>) },
                { key: 'a', header: '', align: 'right', render: (a) => (
                  <div className="flex justify-end gap-2">
                    {!a.acknowledged && <Button size="sm" variant="quiet" disabled={!available} onClick={() => actions.acknowledge([a.id])}>Acknowledge</Button>}
                    <Button size="sm" onClick={() => go('wastage', { open: true, materialId: a.material.id })}>Record wastage</Button>
                  </div>
                ) },
              ]}
            />
          )}
        </Card>
      )}
    </div>
  );
}
