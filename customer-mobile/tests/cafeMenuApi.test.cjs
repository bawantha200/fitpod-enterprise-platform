const assert = require('node:assert/strict');
const { test } = require('node:test');
const { createCafeMenuApi, mapPublicCafeMenu } = require('../src/services/cafeMenuApi.cjs');

const menuPayload = {
  categories: [{ id: 'category-uuid', name: 'Smoothies' }],
  items: [{ id: 'item-uuid', categoryId: 'category-uuid', name: 'Protein smoothie',
    description: 'Banana and oats', sellingPrice: '650.50', imageUrl: 'https://images.example/smoothie.webp',
    isAvailable: true }],
};

test('maps the public backend menu fields and leaves unsupported size out', () => {
  const menu = mapPublicCafeMenu(menuPayload);
  assert.deepEqual(menu.categories[0], { id: 'category-uuid', name: 'Smoothies' });
  assert.deepEqual(menu.items[0], {
    id: 'item-uuid', categoryId: 'category-uuid', name: 'Protein smoothie', price: 650.5,
    description: 'Banana and oats', imageUrl: 'https://images.example/smoothie.webp', isAvailable: true,
  });
  assert.equal(Object.prototype.hasOwnProperty.call(menu.items[0], 'sizeMl'), false);
});

test('requests the shared menu route and rejects failures without mock fallback', async () => {
  const paths = [];
  const api = createCafeMenuApi(async (path) => {
    paths.push(path);
    return { status: 200, data: { success: true, data: menuPayload } };
  });
  assert.deepEqual(await api.getMenu(), mapPublicCafeMenu(menuPayload));
  assert.deepEqual(paths, ['/cafe/menu']);

  const unavailable = createCafeMenuApi(async () => ({ status: 503, data: { success: false, message: 'Unavailable' } }));
  await assert.rejects(unavailable.getMenu(), /Unavailable/);
});
