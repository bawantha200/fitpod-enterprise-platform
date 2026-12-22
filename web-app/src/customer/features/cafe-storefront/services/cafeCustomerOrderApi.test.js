import test from 'node:test';
import assert from 'node:assert/strict';
import { createCafeCustomerOrderApi } from './cafeCustomerOrderApi.js';

test('customer API adapter delegates Cafe order requests to the injected transport', async () => {
  const requests = [];
  const api = createCafeCustomerOrderApi(async (request) => {
    requests.push(request);
    return { status: 201, data: { success: true, data: {
      id: 'order-uuid', orderNumber: 'FC-101', source: 'mobile', status: 'pending',
      items: [{ menuItemId: 'menu-item-uuid', name: 'Tea', quantity: 1, unitPrice: '125.00' }],
      total: '125.00', paymentMethod: 'online', notes: '',
    } } };
  });

  const order = await api.createCustomerOrder({
    items: [{ menuItemId: 'menu-item-uuid', quantity: 1 }],
    pickupAt: '2026-12-20T10:15:00.000Z', paymentMethod: 'online', note: '',
  });

  assert.equal(requests[0].path, '/orders');
  assert.deepEqual(requests[0].data.items, [{ menuItemId: 'menu-item-uuid', quantity: 1 }]);
  assert.equal(order.total, 125);
  assert.equal(order.status, 'pending');
  assert.equal(order.paymentMethod, 'online');
  assert.equal(Object.hasOwn(order, 'paymentStatus'), false);
});

test('customer API adapter preserves API errors for the UI', async () => {
  const api = createCafeCustomerOrderApi(async () => {
    throw { response: { status: 409, data: { message: 'Menu price changed.' } } };
  });

  await assert.rejects(api.getCustomerOrders(), /Menu price changed\./);
});
