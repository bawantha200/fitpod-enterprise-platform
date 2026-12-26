import { useState } from 'react';
import { Calculator, Pencil, Plus, Trash2 } from 'lucide-react';
import { MaterialForm } from './RawMaterialsPage';
import useInventory from '../../viewmodels/useInventory';
import { fmtNum } from '../../models/inventoryHelpers';
import { Badge, Button, Callout, Card, ConfirmDialog, EmptyState, IconButton, PageHeader, Table, inputCls } from '../components/ui';


function RecipeEditor({ item, initial, onCancel, onSaved }) {
  const { materials, actions, available, can, menuItems } = useInventory();
  const [name, setName] = useState(item?.name ?? '');
  const [addingMaterial, setAddingMaterial] = useState(false);
  const duplicate = menuItems.some(entry => entry.id !== item?.id &&
    entry.name.trim().toLowerCase() === name.trim().toLowerCase());
  const [rows, setRows] = useState(initial.length ? initial.map((r) => ({ ...r })) : [{ materialId: '', qty: '' }]);
  const [tried, setTried] = useState(false);
  const upd = (i, k, v) => setRows(rows.map((r, idx) => (idx === i ? { ...r, [k]: v } : r)));
  const dup = (r, i) => r.materialId && rows.findIndex((x) => x.materialId === r.materialId) !== i;
  const validQty = value => /^\d{1,9}(?:\.\d{1,3})?$/.test(String(value)) && Number(value) > 0;
  const bad = (r, i) => !materials.some(m => m.id === r.materialId && m.active) || !validQty(r.qty) || dup(r, i);
  const unitOf = (id) => materials.find((m) => m.id === id)?.unit ?? '';
  const mats = materials.filter((m) => m.active || rows.some((r) => r.materialId === m.id));

  const [saving, setSaving] = useState(false);
  const [failure, setFailure] = useState('');
  const save = async () => {
    setTried(true);
    if (!name.trim() || duplicate || !rows.length || rows.some(bad)) return;
    if (saving || !available) return;
    setSaving(true);
    setFailure('');
    try {
      const id = await actions.saveRecipe(item?.id, rows, name);
      onSaved(id);
    } catch {
      setFailure('Recipe could not be saved locally. Check browser storage and your Staff permissions.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <fieldset disabled={saving} className="min-w-0">
      <legend className="mb-3 text-sm font-semibold">Recipe details</legend>
      <label className="mb-4 block text-xs text-adm-muted">Recipe name
        <input className={inputCls} value={name} maxLength={150} readOnly={Boolean(item && !item.local)}
          onChange={event => setName(event.target.value)} placeholder="e.g. Banana oat smoothie" />
      </label>
      {(duplicate || (tried && !name.trim())) && <p role="alert" className="mb-3 text-xs text-adm-red">
        {duplicate ? 'This name is already in use. Select the existing recipe to edit it.' : 'Enter a recipe name.'}
      </p>}
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h4 className="text-sm font-semibold">Ingredients per serving</h4>
        {can('materials.create') && <Button size="sm" icon={Plus} onClick={() => setAddingMaterial(true)}>Add raw material</Button>}
      </div>
      {addingMaterial && <MaterialForm onClose={() => setAddingMaterial(false)} />}
      {!mats.length && <p className="mb-3 text-sm text-adm-orange">{can('materials.create')
        ? 'Add your first raw material, then select it below.' : 'An active raw material is needed. Ask a material manager to add one.'}</p>}
      {failure && <p role="alert" className="mb-3 text-sm text-adm-red">{failure}</p>}
      <div className="space-y-2">
        {rows.map((r, i) => (
          <div key={i} className="flex flex-wrap items-start gap-2">
            <div className="min-w-[180px] flex-1">
              <select aria-label="Ingredient" className={inputCls} value={r.materialId} onChange={(e) => upd(i, 'materialId', e.target.value)}>
                <option value="">Choose ingredient</option>
                {mats.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
              </select>
              {r.materialId && !materials.some(m => m.id === r.materialId && m.active) && <p className="text-xs text-adm-red">Choose an active ingredient.</p>}
              {tried && dup(r, i) && <p className="mt-1 text-[11px] text-adm-red">Already added</p>}
            </div>
            <div className="w-32">
              <div className="relative">
                <input aria-label="Quantity" type="number" min="0" step="any" className={`${inputCls} pr-10`} value={r.qty} onChange={(e) => upd(i, 'qty', e.target.value)} placeholder="Qty" />
                <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs text-adm-muted">{unitOf(r.materialId)}</span>
              </div>
              {tried && r.materialId && !validQty(r.qty) && <p className="mt-1 text-[11px] text-adm-red">Use a positive quantity with up to three decimal places.</p>}
            </div>
            <IconButton label="Remove ingredient" icon={Trash2} tone="danger" onClick={() => setRows(rows.filter((_, idx) => idx !== i))} />
          </div>
        ))}
      </div>
      {tried && !rows.length && <p className="mt-2 text-[11px] text-adm-red">Add at least one ingredient</p>}
      {tried && rows.some((r) => !r.materialId) && <p className="mt-2 text-[11px] text-adm-red">Choose an ingredient for every row</p>}
      <div className="mt-4 flex flex-wrap gap-2">
        <Button icon={Plus} disabled={rows.length >= 50} onClick={() => setRows([...rows, { materialId: '', qty: '' }])}>Add ingredient</Button>
        <span className="flex-1" />
        <Button onClick={onCancel}>Cancel</Button>
        <Button variant="primary" disabled={!available} onClick={save}>{saving ? 'Saving…' : initial.length ? 'Update recipe' : 'Save recipe'}</Button>
      </div>
    </fieldset>
  );
}

function Requirements({ recipe }) {
  const { materials } = useInventory();
  const [servings, setServings] = useState('10');
  const n = Number(servings);
  const valid = Number.isSafeInteger(n) && n > 0;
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
      {!valid ? <p role="alert" className="text-adm-red">Enter a positive whole number of servings.</p> : <Table
        rowKey="id"
        columns={[
          { key: 'name', header: 'Ingredient' },
          { key: 'need', header: 'Needed', align: 'right', render: (l) => `${fmtNum(l.need)} ${l.unit}` },
          { key: 'have', header: 'In stock', align: 'right', render: (l) => `${fmtNum(l.have)} ${l.unit}` },
          { key: 'ok', header: 'Check', render: (l) => (l.short > 0 ? <Badge tone="red">Short by {fmtNum(l.short)} {l.unit}</Badge> : <Badge tone="green">Enough</Badge>) },
        ]}
        rows={lines}
      />}
    </Card>
  );
}

export default function RecipesPage() {
  const { recipes, materials, actions, available, can, menuItems: inventoryMenu, standaloneRecipes = [] } = useInventory();
  const [query, setQuery] = useState('');
  const menuItems = inventoryMenu.filter(i => i.name.toLowerCase().includes(query.trim().toLowerCase()));
  const [selection, setSelection] = useState(null);
  const [editing, setEditing] = useState(false);
  const [creating, setCreating] = useState(false);
  const [confirm, setConfirm] = useState(false);

  const item = menuItems.find((i) => i.id === selection) ?? menuItems[0];
  const selId = item?.id;
  const recipe = recipes[selId];
  const canCreate = can('recipes.create') && available;
  const closeEditor = () => { setCreating(false); setEditing(false); };
  const saved = id => { setQuery(''); setSelection(id); closeEditor(); };
  const pick = (id) => { setSelection(id); setEditing(false); };

  const incomplete = recipe && (!recipe.length || recipe.some(r => !(r.qty > 0) || !materials.some(m => m.id === r.materialId && m.active)));
  const lines = (incomplete ? [] : recipe || []).map((r) => {
    const m = materials.find((x) => x.id === r.materialId);
    return { id: r.materialId, name: m.name, qty: r.qty, unit: m.unit };
  });

  return (
    <div>
      <PageHeader eyebrow="Inventory" title="Recipes" subtitle="Review ingredients and quantities per serving."
        actions={canCreate && <Button variant="primary" icon={Plus} disabled={editing} onClick={() => {
          setCreating(true);
          setEditing(true);
        }}>Add recipe</Button>} />
      <div className="grid gap-4 lg:grid-cols-[300px_1fr]">
        <Card flush className="self-start overflow-hidden" title="Recipe list" subtitle="Select a recipe to view or edit">
          <div className="p-3"><input disabled={editing} aria-label="Search recipes" placeholder="Search recipes" className={inputCls} value={query} onChange={e => { setQuery(e.target.value); setEditing(false); setConfirm(false); }} /></div>
          {!menuItems.length && <EmptyState title={query ? 'No matching recipes.' : 'No recipes yet.'} />}
          <ul>
            {menuItems.map((i) => {
              const r = recipes[i.id];
              return (
                <li key={i.id} className="border-t border-adm-line">
                  <button type="button" disabled={editing} onClick={() => pick(i.id)} aria-current={i.id === selId} className={`flex w-full items-center justify-between gap-3 px-4 py-3 text-left hover:bg-[#1c1c1c] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-adm-lime ${i.id === selId ? 'bg-[#1c1c1c]' : ''}`}>
                    <span className="min-w-0">
                      <span className={`block truncate text-[13px] font-semibold ${i.id === selId ? 'text-adm-lime' : ''}`}>{i.name}</span>
                      <span className="text-[11px] text-adm-muted">{i.categoryName}</span>
                    </span>
                    {r?.length ? <Badge tone="green">{r.length} ingredients</Badge> : <Badge>{available ? 'No recipe' : 'Recipe data unavailable'}</Badge>}
                  </button>
                </li>
              );
            })}
          </ul>
        </Card>

        <div className="min-w-0 space-y-4">
          {creating ? <Card title="Add recipe" subtitle="Saved in this browser only">
            <RecipeEditor initial={[]} onCancel={closeEditor} onSaved={saved} />
          </Card> : item ? <Card
            title={item.name} subtitle={item.categoryName}
            action={
              !editing && (recipe ? can('recipes.update') : canCreate) && (
                <div className="flex gap-2">
                  <Button size="sm" icon={recipe ? Pencil : Plus} variant={recipe ? 'ghost' : 'primary'} onClick={() => setEditing(true)}>{recipe ? 'Edit recipe' : 'Create recipe'}</Button>
                  {recipe && actions.removeRecipe && <Button size="sm" variant="danger" icon={Trash2} disabled={!available} onClick={() => setConfirm(true)}>Remove</Button>}
                </div>
              )
            }
          >
            {editing ? (
              <RecipeEditor key={selId} item={item} initial={recipe || []} onCancel={closeEditor} onSaved={saved} />
            ) : incomplete ? <Callout title="Incomplete recipe">Review inactive or missing ingredients and quantities before calculating servings.</Callout> : recipe ? (
              <>
                <div className="-mx-4 border-t border-adm-line">
                  <Table
                    rowKey="id"
                    columns={[
                      { key: 'name', header: 'Ingredient' },
                      { key: 'qty', header: 'Quantity', align: 'right', render: (l) => `${fmtNum(l.qty, 3)} ${l.unit}` },
                    ]}
                    rows={lines}
                  />
                </div>
              </>
            ) : (
              <EmptyState title="No recipe yet" hint={!can('recipes.create') ? 'Recipe creation requires Staff permission.' :
                !materials.some(m => m.active) ? 'An active raw material is required before adding a recipe.' : 'Choose Create recipe to add ingredients per serving.'} />
            )}
          </Card> : <Card title="Recipe details"><EmptyState title="No recipe selected" hint={canCreate ? 'Use Add recipe to enter a name and ingredients.' : 'Select a recipe from the list.'} /></Card>}
          {recipe && can('stock.read') && !incomplete && !editing && <Requirements recipe={recipe} />}
        </div>
      </div>

      {standaloneRecipes.length > 0 && <Card title="Standalone Inventory recipes"
        subtitle="Migrated M05 recipes; no Café item mapping has been assumed.">
        <ul className="space-y-3">
          {standaloneRecipes.map(recipe => <li key={recipe.id} className="border-t border-adm-line pt-3 first:border-0 first:pt-0">
            <div className="flex items-baseline justify-between gap-3">
              <span className="font-semibold text-white">{recipe.name}</span>
              <span className="text-[11px] text-adm-muted">{recipe.categoryName}</span>
            </div>
            <ul className="mt-2 space-y-1 text-xs text-adm-muted">
              {(recipe.ingredients ?? []).map(line => {
                const material = materials.find(item => item.id === line.materialId);
                return <li key={line.materialId}>{material?.name ?? line.materialId}: {fmtNum(line.qty, 3)} {material?.unit ?? ''}</li>;
              })}
            </ul>
          </li>)}
        </ul>
      </Card>}

      {item && confirm && <ConfirmDialog disabled={!available} danger title={`Remove recipe for ${item.name}?`} confirmLabel="Remove recipe" message="This will remove the saved local recipe and its ingredient list." onConfirm={() => actions.removeRecipe(selId)} onClose={() => setConfirm(false)} />}
    </div>
  );
}
