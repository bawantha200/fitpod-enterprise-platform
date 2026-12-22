import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { createServer } from 'vite';
import { staffFeatures } from '../src/staff/staffMenu.js';

test('Inventory screens render with isolated fixtures and with the offline Staff provider', async t => {
  const vite = await createServer({configFile: false, envDir: false, mode: 'test',
    server: {middlewareMode: true, hmr: false}, optimizeDeps: {noDiscovery: true}});
  t.after(() => vite.close());
  const load = file => vite.ssrLoadModule(file);
  const base = '/src/staff/features/inventory-management/';
  const {default: Preview} = await load('/tests/inventoryPreview.jsx');
  const {default: Offline} = await load(base + 'viewmodels/StaffInventoryProvider.jsx');
  const {StaffSessionContext} = await load('/src/staff/auth/staffSessionContext.js');
  const names = {overview:'Overview', materials:'RawMaterials', recipes:'Recipes', purchases:'Purchases',
    stock:'Stock', wastage:'Wastage', alerts:'Alerts', reports:'Reports'};
  for (const {page} of staffFeatures.filter(f => f.group === 'inventory')) {
    const {default: Page} = await load(base + 'views/pages/' + names[page] + 'Page.jsx');
    const preview = renderToStaticMarkup(h(Preview, {page}));
    assert.match(preview, /Offline preview/);
    assert.match(preview, /<table/);
    assert.doesNotMatch(preview, /Profit by item|Gross margin|Deduct ingredients|NaN|Infinity/);
    const offline = renderToStaticMarkup(h(MemoryRouter, null,
      h(StaffSessionContext.Provider, {value:{session:{permissions:[]}}}, h(Offline, null, h(Page)))));
    assert.match(offline, /Inventory is offline/);
    assert.doesNotMatch(offline, /Chocolate Protein Shake|Offline preview|Profit by item|NaN/);
    if (page === 'reports') {
      assert.match(offline, /Ingredient consumption/);
      assert.match(offline, /Low stock/);
    }
  }
});

test('local recipes can be added, updated, reloaded and isolated by Staff identity', async t => {
  const vite = await createServer({configFile: false, envDir: false, mode: 'test',
    server: {middlewareMode: true, hmr: false}, optimizeDeps: {noDiscovery: true}});
  t.after(() => vite.close());
  const memory = new Map();
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', { configurable:true, value:{
    getItem: key => memory.get(key) ?? null, setItem: (key, value) => memory.set(key, value),
  }});
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, 'localStorage', previous);
    else delete globalThis.localStorage;
  });
  const base = '/src/staff/features/inventory-management/';
  const {default: Provider} = await vite.ssrLoadModule(base + 'viewmodels/StaffInventoryProvider.jsx');
  const {default: Recipes} = await vite.ssrLoadModule(base + 'views/pages/RecipesPage.jsx');
  const {default: useInventory} = await vite.ssrLoadModule(base + 'viewmodels/useInventory.js');
  const {StaffSessionContext} = await vite.ssrLoadModule('/src/staff/auth/staffSessionContext.js');
  let state;
  function Inspect() {
    state = useInventory();
    return h(Recipes);
  }
  const render = (id, grants = ['recipes.create', 'recipes.update', 'materials.create']) => {
    const session = {id, name:'Staff', permissions:['inventory.recipes.read', ...grants.map(g => 'inventory.' + g)]};
    return renderToStaticMarkup(h(MemoryRouter, null, h(StaffSessionContext.Provider,
      {value:{session}}, h(Provider, null, h(Inspect)))));
  };
  assert.match(render('one'), /Add recipe/);
  state.actions.addMaterial({name:'Coffee', category:'Other', unit:'g', supplier:'', stock:100, minStock:5, unitCost:1});
  render('one');
  const materialId = state.materials[0].id;
  const id = state.actions.saveRecipe(null, [{materialId,qty:'1.125'}], 'Latte');
  assert.match(render('one'), /Edit recipe/);
  assert.equal(state.recipes[id][0].qty, 1.125);
  state.actions.saveRecipe(id, [{materialId,qty:'2'}], 'Double latte');
  assert.match(render('one'), /Double latte/);
  assert.equal(state.recipes[id][0].qty, 2);
  assert.equal(state.materials[0].stock, 100);
  assert.doesNotMatch(render('two'), /Double latte/);
  assert.doesNotMatch(render('one', []), /Add recipe|Edit recipe/);
  assert.throws(() => state.actions.saveRecipe(id, [], 'Changed'), /Access denied/);
  render('one');
  state.actions.removeRecipe(id);
  assert.doesNotMatch(render('one'), /Double latte/);
});
