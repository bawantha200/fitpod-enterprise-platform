import { useNavigate } from 'react-router-dom';
import { Boxes, CircleOff, TriangleAlert, BookOpen, Plus, Trash2 } from 'lucide-react';
import useInventory from '../../viewmodels/useInventory';
import { BASE_PATH } from '../../config/moduleConfig';
import { fmtDate, fmtNum, stockState } from '../../models/inventoryHelpers';
import { Button, Card, EmptyState, PageHeader, StatCard, StockBadge, Table } from '../components/ui';

export default function OverviewPage() {
  const navigate = useNavigate();
  const { available, activeMaterials, materials, movements, recipes, can, purchases, wastage } = useInventory();
  const go = (path, state) => navigate(BASE_PATH + '/' + path, { state });
  const shortages = activeMaterials.filter(m => stockState(m) !== 'ok').sort((a,b) => a.stock - b.stock);
  const out = shortages.filter(m => stockState(m) === 'out').length;
  const number = value => available ? value : '—';
  const material = id => materials.find(m => m.id === id);
  const sections = [
    ['movements', 'Recent movements', 'stock', movements, m => [material(m.materialId)?.name, m.ref, (m.qty > 0 ? '+' : '') + fmtNum(m.qty) + ' ' + material(m.materialId)?.unit]],
    ['purchases', 'Recent purchases', 'purchases', purchases, r => [r.supplier, r.id, r.lines.length + ' lines']],
    ['waste', 'Recent wastage', 'wastage', wastage, r => [material(r.materialId)?.name, r.reason, fmtNum(r.qty) + ' ' + material(r.materialId)?.unit]],
  ];
  return (
    <div className="space-y-4">
      <PageHeader eyebrow="Café operations" title="Inventory overview" subtitle="Check ingredient levels and review the latest café activity."
        actions={<>
          {can('waste.read') && can('waste.record') && <Button icon={Trash2} onClick={() => go('wastage', { open: true })}>Record wastage</Button>}
          {can('purchases.read') && can('purchases.record') && <Button variant="primary" icon={Plus} onClick={() => go('purchases', { open: true })}>Record purchase</Button>}
        </>} />
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <StatCard icon={Boxes} label="Active materials" value={number(activeMaterials.length)} />
        <StatCard icon={TriangleAlert} label="Low stock" value={number(shortages.length - out)} tone="warn" />
        <StatCard icon={CircleOff} label="Out of stock" value={number(out)} tone="bad" />
        {can('recipes.read') && <StatCard icon={BookOpen} label="Recipes with ingredients" value={number(Object.values(recipes).filter(r => r.length).length)} />}
      </div>
      <Card flush title="Restock priorities" subtitle="Out of stock and at or below minimum"
        action={can('alerts.read') && <Button size="sm" onClick={() => go('alerts')}>View alerts</Button>}>
        <Table rows={shortages} empty={available ? 'All active materials are above minimum.' : 'Stock levels are unavailable.'} columns={[
          {key:'name', header:'Material'}, {key:'stock', header:'Available', render:m => fmtNum(m.stock) + ' ' + m.unit},
          {key:'minStock', header:'Minimum', render:m => fmtNum(m.minStock) + ' ' + m.unit},
          {key:'status', header:'Status', render:m => <StockBadge state={stockState(m)} />},
          {key:'action', header:'', render:m => can('purchases.read') && can('purchases.record') && <Button size="sm" onClick={() => go('purchases', {open:true, materialId:m.id})}>Restock</Button>},
        ]} />
      </Card>
      <div className="grid gap-4 xl:grid-cols-3">
        {sections.map(([grant,title,path,rows,describe]) => can(grant + '.read') && (
          <Card key={grant} title={title} action={<Button size="sm" onClick={() => go(path, grant === 'movements' ? {tab:'movements'} : {})}>View all</Button>}>
            {!rows.length && <EmptyState title={available ? 'No activity yet' : 'Activity unavailable'} />}
            {rows.slice(0,5).map(row => {
              const [name,detail,value] = describe(row);
              return <div key={row.id} className="flex justify-between gap-3 border-b border-adm-line py-3 text-sm last:border-0">
                <div className="min-w-0"><p className="truncate font-semibold">{name}</p><p className="text-xs text-adm-muted">{fmtDate(row.date)} · {detail}</p></div>
                <span className="shrink-0 tabular-nums">{value}</span>
              </div>;
            })}
          </Card>
        ))}
      </div>
    </div>
  );
}
