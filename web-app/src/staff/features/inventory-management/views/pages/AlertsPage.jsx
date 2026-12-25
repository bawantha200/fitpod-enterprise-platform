import { useState } from 'react';
import { Check } from 'lucide-react';
import useInventory from '../../viewmodels/useInventory';
import { fmtDateFull, fmtNum } from '../../models/inventoryHelpers';
import { Badge, Button, Card, PageHeader, SearchBox, Segmented, StockBadge, Table } from '../components/ui';

export default function AlertsPage() {
  const { alerts, available, actions, can } = useInventory();
  const [filter,setFilter] = useState('all');
  const [query,setQuery] = useState('');
  const rows = alerts.filter(a => a.kind === 'stock' &&
    (filter === 'all' || filter === a.state || (filter === 'open' && !a.acknowledged)) &&
    a.material.name.toLowerCase().includes(query.trim().toLowerCase()))
    .sort((a,b) => Number(b.state === 'out') - Number(a.state === 'out'));
  const pending = rows.filter(a => !a.acknowledged).map(a => a.id);
  const acknowledge = can('alerts.acknowledge');
  return <div>
    <PageHeader eyebrow="Inventory" title="Stock alerts" subtitle="Acknowledging an alert leaves stock unchanged. Edit minimum levels in Raw materials."
      actions={acknowledge && <Button icon={Check} disabled={!available || !pending.length} onClick={() => actions.acknowledge(pending)}>Acknowledge visible</Button>} />
    <div className="mb-4 flex flex-wrap gap-3">
      <Segmented label="Alert filter" value={filter} onChange={setFilter} options={[
        {value:'all',label:'All'}, {value:'open',label:'Unacknowledged'}, {value:'out',label:'Out of stock'}, {value:'low',label:'Low stock'},
      ]} />
      <SearchBox value={query} onChange={setQuery} placeholder="Search materials" />
    </div>
    <Card flush title="Materials needing attention" subtitle={available ? pending.length + ' unacknowledged in this view' : 'Awaiting stock data'}>
      <Table rows={rows} empty={available ? 'No matching alerts.' : 'Stock alerts are unavailable.'} columns={[
        {key:'name',header:'Material',render:a => a.material.name},
        {key:'state',header:'Stock status',render:a => <StockBadge state={a.state} />},
        {key:'stock',header:'Available',render:a => fmtNum(a.material.stock) + ' ' + a.material.unit},
        {key:'min',header:'Minimum',render:a => fmtNum(a.material.minStock) + ' ' + a.material.unit},
        {key:'date',header:'Raised',render:a => a.date ? fmtDateFull(a.date) : '—'},
        {key:'action',header:'Review',render:a => a.acknowledged ? <Badge tone="green">Acknowledged</Badge> :
          acknowledge ? <Button size="sm" disabled={!available} onClick={() => actions.acknowledge([a.id])}>Acknowledge</Button> : 'Pending'},
      ]} />
    </Card>
  </div>;
}
