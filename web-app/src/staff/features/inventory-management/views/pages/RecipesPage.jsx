import { useState } from 'react';
import { Calculator, Pencil, Plus, Trash2 } from 'lucide-react';
import useInventory from '../../viewmodels/useInventory';
import { useStaffCafeCatalogue } from '../../../cafe-management/useStaffCafeCatalogue';
import { fmtLKR, fmtNum, fmtPct, recipeCost, sum } from '../../models/inventoryHelpers';
import { Badge, Button, Callout, Card, ConfirmDialog, EmptyState, IconButton, PageHeader, Table, inputCls } from '../components/ui';

const marginTone = (m) => (m >= 60 ? 'green' : m >= 40 ? 'amber' : 'red');

function RecipeEditor({ itemId, initial, onCancel }) {
  const { materials, actions, available } = useInventory();
  const [rows, setRows] = useState(initial.length ? initial.map((r) => ({ ...r })) : [{ materialId: '', qty: '' }]);
  const [tried, setTried] = useState(false);
  const upd = (i, k, v) => setRows(rows.map((r, idx) => (idx === i ? { ...r, [k]: v } : r)));
  const dup = (r, i) => r.materialId && rows.findIndex((x) => x.materialId === r.materialId) !== i;
  const bad = (r, i) => !r.materialId || !(Number(r.qty) > 0) || dup(r, i);
  const unitOf = (id) => materials.find((m) => m.id === id)?.unit ?? '';
  const mats = materials.filter((m) => m.active || rows.some((r) => r.materialId === m.id));

  const save = () => {
    setTried(true);
    if (!rows.length || rows.some(bad)) return;
    actions.saveRecipe(itemId, rows);
    onCancel();
  };

  return (
    <div>
      <div className="space-y-2">
        {rows.map((r, i) => (
          <div key={i} className="flex flex-wrap items-start gap-2">
            <div className="min-w-[180px] flex-1">
              <select aria-label="Ingredient" className={inputCls} value={r.materialId} onChange={(e) => upd(i, 'materialId', e.target.value)}>
                <option value="">Choose ingredient</option>
                {mats.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
              </select>
              {tried && dup(r, i) && <p className="mt-1 text-[11px] text-adm-red">Already added</p>}
            </div>
            <div className="w-32">
              <div className="relative">
                <input aria-label="Quantity" type="number" min="0" step="any" className={`${inputCls} pr-10`} value={r.qty} onChange={(e) => upd(i, 'qty', e.target.value)} placeholder="Qty" />
                <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs text-adm-muted">{unitOf(r.materialId)}</span>
              </div>
              {tried && r.materialId && !(Number(r.qty) > 0) && <p className="mt-1 text-[11px] text-adm-red">Enter a quantity</p>}
            </div>
            <IconButton label="Remove ingredient" icon={Trash2} tone="danger" onClick={() => setRows(rows.filter((_, idx) => idx !== i))} />
          </div>
        ))}
      </div>
      {tried && !rows.length && <p className="mt-2 text-[11px] text-adm-red">Add at least one ingredient</p>}
      {tried && rows.some((r) => !r.materialId) && <p className="mt-2 text-[11px] text-adm-red">Choose an ingredient for every row</p>}
      <div className="mt-4 flex flex-wrap gap-2">
        <Button icon={Plus} onClick={() => setRows([...rows, { materialId: '', qty: '' }])}>Add ingredient</Button>
        <span className="flex-1" />
        <Button onClick={onCancel}>Cancel</Button>
        <Button variant="primary" disabled={!available} onClick={save}>Save recipe</Button>
      </div>
    </div>
  );
}

function Requirements({ recipe }) {
  const { materials } = useInventory();
  const [servings, setServings] = useState('10');
  const n = Math.max(0, Number(servings) || 0);
  const lines = recipe.map((r) => {
    const m = materials.find((x) => x.id === r.materialId);
    const need = r.qty * n;
    return { id: r.materialId, name: m.name, unit: m.unit, need, have: m.stock, short: Math.max(0, need - m.stock), cap: Math.floor(m.stock / r.qty) };
  });
  const max = Math.min(...lines.map((l) => l.cap));
  return (
    <Card title="Calculate required ingredients" subtitle="Plan a batch and check it against current stock" action={<Calculator size={15} className="text-adm-muted" />}>
      <div className="mb-3 flex flex-wrap items-center gap-3">
        <label className="flex items-center gap-2 text-xs text-adm-muted">
          Servings
          <input type="number" min="1" className={`${inputCls} w-24`} value={servings} onChange={(e) => setServings(e.target.value)} />
        </label>
        <Badge tone={max > 0 ? 'green' : 'red'}>Stock covers {fmtNum(max, 0)} serving{max === 1 ? '' : 's'}</Badge>
      </div>
      <Table
        rowKey="id"
        columns={[
          { key: 'name', header: 'Ingredient' },
          { key: 'need', header: 'Needed', align: 'right', render: (l) => `${fmtNum(l.need)} ${l.unit}` },
          { key: 'have', header: 'In stock', align: 'right', render: (l) => `${fmtNum(l.have)} ${l.unit}` },
          { key: 'ok', header: 'Check', render: (l) => (l.short > 0 ? <Badge tone="red">Short by {fmtNum(l.short)} {l.unit}</Badge> : <Badge tone="green">Enough</Badge>) },
        ]}
        rows={lines}
      />
    </Card>
  );
}

export default function RecipesPage() {
  const { recipes, materials, actions, available } = useInventory();
  const catalogue = useStaffCafeCatalogue({ categories: false });
  const menuItems = catalogue.items;
  const [selection, setSelection] = useState(null);
  const [editing, setEditing] = useState(false);
  const [confirm, setConfirm] = useState(false);

  const item = menuItems.find((i) => i.id === selection) ?? menuItems[0];
  const selId = item?.id;
  const recipe = recipes[selId];
  const cost = recipeCost(recipe, materials);
  const profit = (item?.sellingPrice ?? 0) - cost;
  const margin = item?.sellingPrice ? (profit / item.sellingPrice) * 100 : 0;
  const pick = (id) => { setSelection(id); setEditing(false); };

  const lines = (recipe || []).map((r) => {
    const m = materials.find((x) => x.id === r.materialId);
    return { id: r.materialId, name: m.name, qty: r.qty, unit: m.unit, unitCost: m.unitCost, line: r.qty * m.unitCost };
  });

  return (
    <div>
      <PageHeader eyebrow="Inventory" title="Recipes" subtitle="Review the ingredients and quantities associated with each Café menu item." />
      <div className="grid gap-4 lg:grid-cols-[300px_1fr]">
        <Card flush className="self-start overflow-hidden" title="Cafe menu" subtitle="Managed in Cafe & Orders">
          {catalogue.loading && <p role="status" className="p-4 text-sm text-adm-muted">Loading the catalogue...</p>}
          {catalogue.loadError && <div className="p-4"><p role="alert">{catalogue.loadError}</p><Button onClick={catalogue.reload}>Retry</Button></div>}
          {!catalogue.canReadItems && <EmptyState title="Menu access required" hint="Viewing the Café catalogue requires the menu read permission." />}
          {catalogue.canReadItems && !catalogue.loading && !catalogue.loadError && !menuItems.length && <EmptyState title="The Café catalogue has no items." />}
          <ul>
            {menuItems.map((i) => {
              const r = recipes[i.id];
              const mg = r ? ((i.sellingPrice - recipeCost(r, materials)) / i.sellingPrice) * 100 : null;
              return (
                <li key={i.id} className="border-t border-adm-line">
                  <button type="button" onClick={() => pick(i.id)} aria-current={i.id === selId} className={`flex w-full items-center justify-between gap-3 px-4 py-3 text-left hover:bg-[#1c1c1c] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-adm-lime ${i.id === selId ? 'bg-[#1c1c1c]' : ''}`}>
                    <span className="min-w-0">
                      <span className={`block truncate text-[13px] font-semibold ${i.id === selId ? 'text-adm-lime' : ''}`}>{i.name}</span>
                      <span className="text-[11px] text-adm-muted">{i.categoryName} · {fmtLKR(i.sellingPrice)}</span>
                    </span>
                    {r ? <Badge tone={marginTone(mg)}>{fmtPct(mg)}</Badge> : <Badge>{available ? 'No recipe' : 'Recipe data unavailable'}</Badge>}
                  </button>
                </li>
              );
            })}
          </ul>
        </Card>

        <div className="min-w-0 space-y-4">
          {item ? <Card
            title={item.name} subtitle={`${item.categoryName} · selling price ${fmtLKR(item.sellingPrice)}`}
            action={
              !editing && (
                <div className="flex gap-2">
                  <Button size="sm" icon={recipe ? Pencil : Plus} variant={recipe ? 'ghost' : 'primary'} onClick={() => setEditing(true)}>{recipe ? 'Edit recipe' : 'Create recipe'}</Button>
                  {recipe && <Button size="sm" variant="danger" icon={Trash2} disabled={!available} onClick={() => setConfirm(true)}>Remove</Button>}
                </div>
              )
            }
          >
            {editing ? (
              <RecipeEditor key={selId} itemId={selId} initial={recipe || []} onCancel={() => setEditing(false)} />
            ) : recipe ? (
              <>
                <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
                  {[['Ingredient cost', fmtLKR(cost, 2)], ['Selling price', fmtLKR(item.sellingPrice)], ['Profit per serving', fmtLKR(profit, 2)], ['Gross margin', fmtPct(margin)]].map(([k, v]) => (
                    <div key={k} className="rounded-lg bg-adm-chip p-3"><p className="text-[11px] text-adm-muted">{k}</p><p className="mt-0.5 text-sm font-bold">{v}</p></div>
                  ))}
                </div>
                {margin < 40 && <div className="mb-4"><Callout tone="amber" title="Low margin">Ingredients take {fmtPct((cost / item.sellingPrice) * 100)} of the price. Review the price or portion sizes.</Callout></div>}
                <div className="-mx-4 border-t border-adm-line">
                  <Table
                    rowKey="id"
                    columns={[
                      { key: 'name', header: 'Ingredient' },
                      { key: 'qty', header: 'Quantity', align: 'right', render: (l) => `${fmtNum(l.qty)} ${l.unit}` },
                      { key: 'unitCost', header: 'Unit cost', align: 'right', render: (l) => fmtLKR(l.unitCost, 2) },
                      { key: 'line', header: 'Cost', align: 'right', render: (l) => fmtLKR(l.line, 2) },
                      { key: 'share', header: 'Share', align: 'right', render: (l) => fmtPct((l.line / sum(lines, (x) => x.line)) * 100) },
                    ]}
                    rows={lines}
                  />
                </div>
              </>
            ) : (
              <EmptyState title={available ? "No recipe yet" : "Recipe data unavailable"} hint="You can open the recipe editor. Saving requires the inventory API." action={<Button variant="primary" icon={Plus} onClick={() => setEditing(true)}>Create recipe</Button>} />
            )}
          </Card> : <Card title="Recipe details"><EmptyState title="Select a menu item" hint="Recipe data will appear here when inventory is connected." /></Card>}
          {recipe && !editing && <Requirements recipe={recipe} />}
        </div>
      </div>

      {item && confirm && <ConfirmDialog disabled={!available} danger title={`Remove recipe for ${item.name}?`} confirmLabel="Remove recipe" message="Future orders of this item will no longer deduct ingredients, and its cost will not be calculated." onConfirm={() => actions.removeRecipe(selId)} onClose={() => setConfirm(false)} />}
    </div>
  );
}
