const test = require('node:test');
const assert = require('node:assert/strict');
const { createCafeOrderApi } = require('../src/services/cafeOrderApi.cjs');

const dto = (overrides = {}) => ({
  id: 'order-uuid', orderNumber: 'FC-101', source: 'mobile', customerName: 'Customer', customerId: 'customer-uuid',
  staffId: null, pickupAt: '2026-01-01T10:00:00.000Z', paymentMethod: 'online',
  items: [{ menuItemId: 'menu-uuid', name: 'Coffee', quantity: 1, unitPrice: 450, categoryId: 'category-uuid' }],
  notes: '', total: '450.00', status: 'pending', rejectionReason: '', createdAt: '2026-01-01T09:00:00.000Z',
  updatedAt: '2026-01-01T09:00:00.000Z', statusHistory: [], ...overrides,
});

test('mobile Customer create sends menu UUIDs and uses the server-calculated pending order', async () => {
  const calls = [];
  const api = createCafeOrderApi(async (request) => {
    calls.push(request);
    return { status: 201, data: { success: true, data: dto() } };
  });
  const order = await api.createCustomerOrder({ items: [{ menuItemId: 'menu-uuid', quantity: 1 }], pickupAt: dto().pickupAt, paymentMethod: 'online', note: '' });
  assert.equal(calls[0].path, '/orders');
  assert.equal(calls[0].data.items[0].menuItemId, 'menu-uuid');
  assert.equal(order.total, 450);
  assert.equal(order.status, 'pending');
  assert.equal(Object.hasOwn(order, 'paymentStatus'), false);
});

test('mobile history and detail read through the Customer API and surface failures', async () => {
  const calls = [];
  const api = createCafeOrderApi(async (request) => {
    calls.push(request);
    return { data: { success: true, data: request.path === '/orders/my' ? [dto()] : dto() } };
  });
  assert.equal((await api.getCustomerOrders())[0].id, 'order-uuid');
  assert.equal((await api.getCustomerOrder('order-uuid')).orderNumber, 'FC-101');
  assert.deepEqual(calls.map(({ path }) => path), ['/orders/my', '/orders/order-uuid']);

  const failing = createCafeOrderApi(async () => { throw { response: { status: 503, data: { message: 'Service unavailable.' } } }; });
  await assert.rejects(failing.getCustomerOrders(), /Service unavailable\./);
});
