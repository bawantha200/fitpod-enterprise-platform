import test from 'node:test';
import assert from 'node:assert/strict';
import { createCafeAdminApi, mapCafeCategory, mapCafeMenuItem } from './cafeAdminApi.js';
import { validateMenuItemInput } from '../../../../shared/models/cafe/cafeMenuItem.js';

const response = (data, status = 200) => ({
  status,
  data: { success: true, data },
});

test('maps backend category and menu item DTOs into the Admin view model fields', () => {
  assert.deepEqual(mapCafeCategory({ id: 'category-uuid', name: 'Smoothies', isActive: false, sortOrder: 3 }), {
    id: 'category-uuid', name: 'Smoothies', description: null, isActive: false, sortOrder: 3,
  });
  assert.deepEqual(mapCafeMenuItem({
    id: 'item-uuid', categoryId: 'category-uuid', name: 'Protein smoothie', sellingPrice: '650.50',
    description: null, imageUrl: 'https://images.example.com/smoothie.webp', isAvailable: false,
  }), {
    id: 'item-uuid', categoryId: 'category-uuid', name: 'Protein smoothie', price: 650.5,
    description: '', imageUrl: 'https://images.example.com/smoothie.webp', isAvailable: false,
  });
});

test('omits sizeMl validation for Admin forms while retaining the shared default validation', () => {
  const values = {
    name: 'Protein smoothie', categoryId: 'category-uuid', price: '650',
    description: '', isAvailable: true,
  };
  const context = { categoryIds: ['category-uuid'], otherItems: [] };
  const admin = validateMenuItemInput(values, { ...context, includeSizeMl: false, includeImageUrl: true });
  assert.deepEqual(admin.errors, {});
  assert.equal(Object.hasOwn(admin.values, 'sizeMl'), false);
  const shared = validateMenuItemInput(values, context);
  assert.equal(typeof shared.errors.sizeMl, 'string');
});

test('uses Café Admin routes and maps Admin form fields to backend request fields', async () => {
  const calls = [];
  const api = createCafeAdminApi(async (options) => {
    calls.push(options);
    if (options.path === '/admin/categories' && options.method === 'POST') {
      return response({ id: 'category-uuid', name: options.data.name });
    }
    if (options.path === '/admin/items' && options.method === 'POST') {
      return response({
        id: 'item-uuid', categoryId: options.data.categoryId, name: options.data.name,
        sellingPrice: options.data.sellingPrice, description: options.data.description,
        imageUrl: options.data.imageUrl, isAvailable: options.data.isAvailable,
      }, 201);
    }
    return response([]);
  });

  assert.equal((await api.createCategory('Smoothies')).id, 'category-uuid');
  const createdItem = await api.createMenuItem({
    name: 'Protein smoothie', categoryId: 'category-uuid', price: 650,
    description: 'Banana and oats', imageUrl: 'https://images.example.com/smoothie.webp', isAvailable: true,
  });
  assert.equal(createdItem.price, 650);
  assert.deepEqual(calls[0], { path: '/admin/categories', method: 'POST', data: { name: 'Smoothies' } });
  assert.deepEqual(calls[1], {
    path: '/admin/items', method: 'POST',
    data: {
      name: 'Protein smoothie', categoryId: 'category-uuid', sellingPrice: 650,
      description: 'Banana and oats', isAvailable: true, imageUrl: 'https://images.example.com/smoothie.webp',
    },
  });
});

test('supports category activation and item availability endpoint shapes', async () => {
  const calls = [];
  const api = createCafeAdminApi(async (options) => {
    calls.push(options);
    return response(options.path.endsWith('/active')
      ? { id: 'category-uuid', name: 'Smoothies', isActive: false }
      : { id: 'item-uuid', categoryId: 'category-uuid', name: 'Smoothie', sellingPrice: 1, isAvailable: false });
  });
  await api.setCategoryActive('category-uuid', false);
  await api.setItemAvailability('item-uuid', false);
  assert.deepEqual(calls, [
    { path: '/admin/categories/category-uuid/active', method: 'PATCH', data: { isActive: false } },
    { path: '/admin/items/item-uuid/availability', method: 'PATCH', data: { isAvailable: false } },
  ]);
});

test('covers Admin list, detail, update and delete endpoints', async () => {
  const calls = [];
  const category = { id: 'category-uuid', name: 'Smoothies' };
  const item = { id: 'item-uuid', categoryId: 'category-uuid', name: 'Smoothie', sellingPrice: 10, isAvailable: true };
  const api = createCafeAdminApi(async (options) => {
    calls.push(options);
    if (options.method === 'DELETE') return response({ id: options.path.includes('categories') ? 'category-uuid' : 'item-uuid', deleted: true });
    if (options.path === '/admin/categories') return response(options.method === 'GET' ? [category] : category);
    if (options.path === '/admin/items') return response(options.method === 'GET' ? [item] : item);
    if (options.path.endsWith('/items/item-uuid')) return response(item);
    return response(category);
  });

  await api.getCategories();
  await api.getMenuItems();
  await api.getMenuItem('item-uuid');
  await api.updateCategory('category-uuid', 'New name');
  await api.updateMenuItem('item-uuid', {
    name: 'Smoothie', categoryId: 'category-uuid', price: 12,
    description: '', imageUrl: null, isAvailable: true,
  });
  await api.removeCategory('category-uuid');
  await api.removeMenuItem('item-uuid');

  assert.deepEqual(calls.map(({ method = 'GET', path }) => `${method} ${path}`), [
    'GET /admin/categories',
    'GET /admin/items',
    'GET /admin/items/item-uuid',
    'PATCH /admin/categories/category-uuid',
    'PATCH /admin/items/item-uuid',
    'DELETE /admin/categories/category-uuid',
    'DELETE /admin/items/item-uuid',
  ]);
});

test('loads report data with the selected period, timezone, category and order-type filters', async () => {
  const calls = [];
  const report = {
    period: { type: 'daily', label: 'Monday, 15 December 2026', granularity: 'hour' },
    summary: { ordersPlaced: 4, completedOrders: 1, pendingOrders: 1, sales: 500 },
    trend: [], orders: [], categoryBreakdown: [], topItems: [], sourceBreakdown: [], hourBreakdown: [],
  };
  const api = createCafeAdminApi(async (options) => {
    calls.push(options);
    return response(report);
  });
  assert.equal(await api.getReport({
    period: {
      start: '2026-12-15T00:00:00.000Z', end: '2026-12-16T00:00:00.000Z',
      type: 'daily', label: 'Monday, 15 December 2026', granularity: 'hour',
    },
    filters: { categoryId: 'category-uuid', source: 'walk_in' },
    timeZone: 'UTC',
  }), report);
  assert.deepEqual(calls, [{
    path: '/admin/reports', method: 'GET', params: {
      from: '2026-12-15T00:00:00.000Z', to: '2026-12-16T00:00:00.000Z',
      periodType: 'daily', periodLabel: 'Monday, 15 December 2026', granularity: 'hour',
      timeZone: 'UTC', categoryId: 'category-uuid', orderType: 'walk_in',
    },
  }]);
});

test('surfaces report API failures for the Reports view model error and retry state', async () => {
  const api = createCafeAdminApi(async () => {
    throw Object.assign(new Error('Report service unavailable.'), { status: 503 });
  });
  await assert.rejects(api.getReport({
    period: { start: '2026-12-15T00:00:00.000Z', end: '2026-12-16T00:00:00.000Z' },
    filters: {}, timeZone: 'UTC',
  }), (error) => error.status === 503 && error.message === 'Report service unavailable.');
});

test('fails closed when no request dependency is supplied and reports unsuccessful API responses', async () => {
  assert.throws(() => createCafeAdminApi(), /requires an authenticated Café-namespaced request function/);
  const api = createCafeAdminApi(async () => ({
    status: 401, data: { success: false, message: 'Staff authorization is required.', data: { code: 'STAFF_AUTH_REQUIRED' } },
  }));
  await assert.rejects(api.getCategories(), (error) => error.status === 401 && error.code === 'STAFF_AUTH_REQUIRED');
});

test('surfaces the backend category-reference conflict without hiding other request errors', async () => {
  const conflict = createCafeAdminApi(async () => { throw Object.assign(new Error('sanitized'), { status: 409 }); });
  await assert.rejects(conflict.removeCategory('category-uuid'), (error) =>
    error.status === 409 && /menu items reference it/.test(error.message));
  const unavailable = createCafeAdminApi(async () => { throw Object.assign(new Error('safe failure'), { status: 503 }); });
  await assert.rejects(unavailable.getCategories(), (error) => error.status === 503 && error.message === 'safe failure');
});
