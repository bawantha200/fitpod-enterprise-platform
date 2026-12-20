import test from 'node:test';
import assert from 'node:assert/strict';
import { createCafeCustomerMenuApi, mapPublicCafeMenu } from './cafeCustomerMenuApi.js';

const menuPayload = {
  categories: [{ id: 'category-uuid', name: 'Smoothies' }],
  items: [{ id: 'item-uuid', categoryId: 'category-uuid', name: 'Protein smoothie',
    description: 'Banana and oats', sellingPrice: '650.50', imageUrl: 'https://images.example/smoothie.webp',
    isAvailable: true }],
};

test('maps the public backend menu DTO to customer menu fields without inventing size data', () => {
  const menu = mapPublicCafeMenu(menuPayload);
  assert.deepEqual(menu.categories[0], { id: 'category-uuid', name: 'Smoothies' });
  assert.deepEqual(menu.items[0], {
    id: 'item-uuid', categoryId: 'category-uuid', name: 'Protein smoothie', price: 650.5,
    description: 'Banana and oats', imageUrl: 'https://images.example/smoothie.webp', isAvailable: true,
  });
  assert.equal(Object.hasOwn(menu.items[0], 'sizeMl'), false);
});

test('loads only through the public Café menu endpoint and does not attach credentials', async () => {
  const calls = [];
  const api = createCafeCustomerMenuApi(async (options) => {
    calls.push(options);
    return { status: 200, data: { success: true, data: menuPayload } };
  });
  assert.deepEqual(await api.getMenu(), mapPublicCafeMenu(menuPayload));
  assert.deepEqual(calls, [{ path: '/menu' }]);
});

test('rejects invalid responses rather than falling back to mock menu data', async () => {
  const api = createCafeCustomerMenuApi(async () => ({ status: 503, data: { success: false, message: 'Unavailable' } }));
  await assert.rejects(api.getMenu(), /Unavailable/);
  assert.throws(() => mapPublicCafeMenu({ categories: [], items: [{}] }), /invalid menu item/i);
});
