const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { createStaffPortalService } = require('../src/modules/staff/services/staffPortalService');
const { validRecipe } = require('../src/modules/inventory/services/recipeService');

const itemId = randomUUID();
const materialId = randomUUID();
const request = { itemId, ingredients: [{ materialId, qty: '0.125' }] };
const read = 'inventory.recipes.read';
const create = 'inventory.recipes.create';

function fixture(permissions, { duplicate, fail, inactive } = {}) {
  const calls = [];
  const db = {
    async connect() { return db; },
    release() { calls.push('release'); },
    async query(sql, params) {
      calls.push(sql);
      if (sql.includes('FROM public.staff_portal_sessions')) return { rows: [{ id: 'actor' }] };
      if (sql.includes('AS staff_profile_id')) return { rows: [{ permissions }] };
      if (sql.includes('AS allowed')) return { rows: [{ allowed: true }] };
      if (sql.startsWith('SELECT 1 FROM public.recipe_items')) return { rowCount: duplicate ? 1 : 0 };
      if (sql.includes('public.m05_inventory_recipes')) {
        return { rows: [{ id: randomUUID(), legacyId: 'R-1', name: 'Standalone', categoryName: 'Cafe', ingredients: [{ materialId, qty: 1 }] }] };
      }
      if (sql.includes('INSERT INTO public.recipe_items')) {
        assert.deepEqual(params, [itemId, [materialId], [0.125]]);
        if (fail) throw new Error('simulated failure');
        return { rowCount: inactive ? 0 : 1 };
      }
      return { rows: [] };
    },
  };
  return { service: createStaffPortalService(db, { shared: true }), calls };
}

test('validates recipe structure, duplicate materials and NUMERIC(12,3)', () => {
  assert.ok(validRecipe(request));
  for (const qty of [0, -1, 0.0001, 1e9, '1e2', null, true, '', '0.000']) {
    assert.equal(validRecipe({ itemId, ingredients: [{ materialId, qty }] }), false);
  }
  assert.equal(validRecipe({ ...request, actor: 'forged' }), false);
  assert.equal(validRecipe({ itemId, ingredients: [] }), false);
  assert.equal(validRecipe({ itemId, ingredients: [...request.ingredients, { materialId: materialId.toUpperCase(), qty: 2 }] }), false);
});

test('read and create grants are both required before accessing recipe rows', async () => {
  for (const grants of [[], [read], [create], ['cafe.menu.read']]) {
    const { service, calls } = fixture(grants);
    assert.equal((await service.createRecipe('test', request)).status, 403);
    assert.ok(!calls.some(sql => sql.includes('public.recipe_items')));
  }
});

test('recipe lookup excludes stock without the stock grant', async () => {
  const { service, calls } = fixture([read]);
  const result = await service.recipes('test');
  assert.equal(result.status, 200);
  assert.deepEqual(result.data.standaloneRecipes, []);
  assert.ok(!calls.some(sql => sql.includes('current_quantity')));
});

test('successful recipe creation locks before checking and commits once', async () => {
  const { service, calls } = fixture([read, create]);
  const result = await service.createRecipe('test', request);
  assert.deepEqual(result, { status: 200, data: { itemId, ingredients: [{ materialId, qty: 0.125 }] } });
  const lock = calls.findIndex(sql => sql.includes('46191'));
  assert.ok(lock > 0 && lock < calls.findIndex(sql => sql.includes('SELECT 1 FROM public.recipe_items')));
  assert.deepEqual(calls.slice(-2), ['COMMIT', 'release']);
});

test('duplicate recipes and inactive materials do not report success', async () => {
  const { service, calls } = fixture([read, create], { duplicate: true });
  assert.equal((await service.createRecipe('test', request)).status, 409);
  assert.ok(!calls.some(sql => sql.includes('INSERT INTO')));
  const inactive = fixture([read, create], { inactive: true });
  assert.equal((await inactive.service.createRecipe('test', request)).status, 400);
});

test('insert failure rolls back and releases the Staff connection', async () => {
  const { service, calls } = fixture([read, create], { fail: true });
  await assert.rejects(service.createRecipe('test', request), /simulated failure/);
  assert.deepEqual(calls.slice(-2), ['ROLLBACK', 'release']);
});
