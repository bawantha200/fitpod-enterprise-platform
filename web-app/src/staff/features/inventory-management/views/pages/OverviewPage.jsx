import { useNavigate } from 'react-router-dom';
import { TriangleAlert, Boxes, Clock, Plus, Trash2, Wallet } from 'lucide-react';
import useInventory from '../../viewmodels/useInventory';
import { useIngredientUsage, useProfitAnalysis } from '../../viewmodels/useProfitAnalysis';
import { BASE_PATH } from '../../config/moduleConfig';
import { daysUntil, fmtDate, fmtLKR, fmtNum, fmtPct, sum, dayOffset } from '../../models/inventoryHelpers';
import { Badge, Button, Card, EmptyState, PageHeader, StatCard } from '../components/ui';
import { BarChart, HBarList } from '../components/charts';

const typeTone = { purchase: 'green', order: 'grey', wastage: 'red', adjustment: 'amber' };
const typeLabel = { purchase: 'Purchase', order: 'Cafe order', wastage: 'Wastage', adjustment: 'Adjustment' };

export default function OverviewPage({ operationalPreview = false }) {
  const navigate = useNavigate();
  const { alerts, stockValue, wastage, movements, materials } = useInventory();
  const week = useProfitAnalysis(7);
  const usage = useIngredientUsage(7);

  const open = alerts.filter((a) => !a.acknowledged);
  const lowCount = alerts.filter((a) => a.kind === 'stock').length;
  const outCount = alerts.filter((a) => a.kind === 'stock' && a.state === 'out').length;
  const expCount = alerts.filter((a) => a.kind === 'expiry').length;
  const weekWaste = sum(wastage.filter((w) => w.date >= dayOffset(-6)), (w) => w.cost);
  const nameOf = (id) => materials.find((m) => m.id === id);
  const go = (p, state) => navigate(`${BASE_PATH}/${p}`, { state });

  return (
    <div>
      <PageHeader
        eyebrow={operationalPreview ? 'Inventory overview' : 'Cafe inventory & profit'}
        title="Know what's on the shelf."
        subtitle={operationalPreview ? 'Demo stock, alerts, and waste for the FitPod café.' : 'Live stock, waste and margins for the FitPod cafe.'}
        actions={
          <>
            <Button icon={Trash2} onClick={() => go('wastage', { open: true })}>Record wastage</Button>
            <Button variant="primary" icon={Plus} onClick={() => go('purchases', { open: true })}>Record purchase</Button>
          </>
        }
      />

      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <StatCard icon={Wallet} label="Stock value" value={fmtLKR(stockValue)} note={`${materials.filter((m) => m.active).length} active materials`} tone="muted" />
        <StatCard icon={TriangleAlert} label="Low or out of stock" value={lowCount} note={`${outCount} out of stock`} tone={lowCount ? 'warn' : 'good'} />
        <StatCard icon={Clock} label="Expiring or expired" value={expCount} note="Check alerts & expiry" tone={expCount ? 'warn' : 'good'} />
        <StatCard icon={Boxes} label="Wastage · last 7 days" value={fmtLKR(weekWaste)} note="Cost of discarded stock" tone="muted" />
      </div>

      <div className="mt-4 grid gap-4 xl:grid-cols-5">
        <Card
          className="xl:col-span-3"
          title="Needs attention"
          subtitle={`${open.length} open alert${open.length === 1 ? '' : 's'}`}
          action={<Button size="sm" variant="quiet" onClick={() => go('alerts')}>View all</Button>}
          flush
        >
          {open.length === 0 ? (
            <EmptyState title="All clear" hint="No low stock or expiry alerts right now." />
          ) : (
            <ul>
              {open.slice(0, 6).map((a) => {
                const m = a.material;
                const d = daysUntil(m.expiry);
                return (
                  <li key={a.id} className="flex items-center justify-between gap-3 border-t border-adm-line px-4 py-3">
                    <div className="min-w-0">
                      <p className="truncate text-[13px] font-semibold">{m.name}</p>
                      <p className="text-[11px] text-adm-muted">
                        {a.kind === 'stock'
                          ? `${fmtNum(m.stock)} ${m.unit} left · minimum ${fmtNum(m.minStock)} ${m.unit}`
                          : d < 0 ? `Expired ${fmtDate(m.expiry)}` : `Expires ${fmtDate(m.expiry)} · ${d} day${d === 1 ? '' : 's'} left`}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      {a.kind === 'stock' ? (
                        <>
                          <Badge tone={a.state === 'out' ? 'red' : 'amber'}>{a.state === 'out' ? 'Out' : 'Low'}</Badge>
                          <Button size="sm" onClick={() => go('purchases', { open: true, materialId: m.id })}>Restock</Button>
                        </>
                      ) : (
                        <>
                          <Badge tone={a.state === 'expired' ? 'red' : 'amber'}>{a.state === 'expired' ? 'Expired' : 'Near expiry'}</Badge>
                          <Button size="sm" onClick={() => go('wastage', { open: true, materialId: m.id })}>Discard</Button>
                        </>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>

        {!operationalPreview && <Card className="xl:col-span-2" title="Last 7 days" subtitle="Cafe profit snapshot">
          <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-[13px]">
            <div><dt className="text-xs text-adm-muted">Revenue</dt><dd className="font-bold">{fmtLKR(week.revenue)}</dd></div>
            <div><dt className="text-xs text-adm-muted">Ingredient cost</dt><dd className="font-bold">{fmtLKR(week.cogs)}</dd></div>
            <div><dt className="text-xs text-adm-muted">Gross profit</dt><dd className="font-bold text-adm-lime">{fmtLKR(week.gross)}</dd></div>
            <div><dt className="text-xs text-adm-muted">Gross margin</dt><dd className="font-bold">{fmtPct(week.grossMargin)}</dd></div>
          </dl>
          <div className="mt-5">
            <BarChart
              height={90}
              format={fmtLKR}
              data={week.daily.map((d) => ({ label: new Date(`${d.date}T00:00:00`).toLocaleDateString('en-GB', { weekday: 'short' }).slice(0, 2), value: d.gross }))}
            />
            <p className="mt-2 text-[11px] text-adm-muted">Daily gross profit</p>
          </div>
        </Card>}
      </div>

      <div className="mt-4 grid gap-4 xl:grid-cols-2">
        <Card title="Ingredient usage" subtitle="Highest cost consumed, last 7 days">
          <HBarList items={usage.slice(0, 6).map((u) => ({ label: `${u.name} · ${fmtNum(u.qty, 0)} ${u.unit}`, value: u.cost }))} format={fmtLKR} />
        </Card>

        <Card title="Recent stock movements" action={<Button size="sm" variant="quiet" onClick={() => go('stock', { tab: 'movements' })}>View history</Button>} flush>
          <ul>
            {movements.slice(0, 6).map((m) => (
              <li key={m.id} className="flex items-center justify-between gap-3 border-t border-adm-line px-4 py-2.5 text-[13px]">
                <div className="min-w-0">
                  <p className="truncate font-medium">{nameOf(m.materialId)?.name}</p>
                  <p className="text-[11px] text-adm-muted">{fmtDate(m.date)} · {m.time} · {m.ref}</p>
                </div>
                <div className="flex shrink-0 items-center gap-3">
                  <Badge tone={typeTone[m.type]}>{typeLabel[m.type]}</Badge>
                  <span className={`w-20 text-right tabular-nums ${m.qty > 0 ? 'text-adm-green' : 'text-adm-muted'}`}>
                    {m.qty > 0 ? '+' : ''}{fmtNum(m.qty)} {nameOf(m.materialId)?.unit}
                  </span>
                </div>
              </li>
            ))}
          </ul>
        </Card>
      </div>
    </div>
  );
}
