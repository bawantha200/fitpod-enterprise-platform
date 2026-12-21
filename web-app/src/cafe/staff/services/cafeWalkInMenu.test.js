import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildWalkInOrderRequest,
  createWalkInMenuLoader,
  filterAvailableWalkInMenu,
} from './cafeWalkInMenu.js';

test('loads only available items from active categories and preserves database UUIDs', async () => {
  const menu = await createWalkInMenuLoader({
    async getMenu() {
      return {
        categories: [
          { id: 'category-active-uuid', name: 'Smoothies', isActive: true },
          { id: 'category-inactive-uuid', name: 'Seasonal', isActive: false },
        ],
        items: [
          { id: 'item-available-uuid', categoryId: 'category-active-uuid', name: 'Smoothie', isAvailable: true },
          { id: 'item-unavailable-uuid', categoryId: 'category-active-uuid', name: 'Unavailable', isAvailable: false },
          { id: 'item-inactive-category-uuid', categoryId: 'category-inactive-uuid', name: 'Seasonal', isAvailable: true },
        ],
      };
    },
  })();

  assert.deepEqual(menu.categories.map(({ id }) => id), ['category-active-uuid']);
  assert.deepEqual(menu.items.map(({ id }) => id), ['item-available-uuid']);
});

test('menu load errors reject without falling back to mock data and a retry can succeed', async () => {
  let attempts = 0;
  const loadMenu = createWalkInMenuLoader({
    async getMenu() {
      attempts += 1;
      if (attempts === 1) throw new Error('Café menu unavailable.');
      return { categories: [{ id: 'category-uuid', name: 'Smoothies' }], items: [
        { id: 'item-uuid', categoryId: 'category-uuid', name: 'Smoothie', isAvailable: true },
      ] };
    },
  });

  await assert.rejects(loadMenu(), /Café menu unavailable/);
  const retried = await loadMenu();
  assert.equal(attempts, 2);
  assert.equal(retried.items[0].id, 'item-uuid');
});

test('walk-in submission sends only actual menu item UUIDs and quantities', () => {
  const request = buildWalkInOrderRequest([
    { menuItemId: 'database-item-uuid', quantity: 2, name: 'Smoothie', price: 650 },
  ], 'Test Customer', 'No ice');

  assert.deepEqual(request, {
    items: [{ menuItemId: 'database-item-uuid', quantity: 2 }],
    customerName: 'Test Customer',
    notes: 'No ice',
  });
  assert.equal(Object.hasOwn(request.items[0], 'price'), false);
});

test('filters items whose category is absent from the active category response', () => {
  const menu = filterAvailableWalkInMenu({
    categories: [{ id: 'active-category', name: 'Smoothies' }],
    items: [{ id: 'orphaned-item', categoryId: 'inactive-or-deleted-category', isAvailable: true }],
  });
  assert.deepEqual(menu.items, []);
});
