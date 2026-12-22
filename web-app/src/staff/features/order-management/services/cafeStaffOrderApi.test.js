import test from 'node:test';
import assert from 'node:assert/strict';
import { createCafeStaffOrderApi } from './cafeStaffOrderApi.js';

const order = { id: 'order-uuid', orderNumber: '1042', source: 'walk_in', status: 'accepted', items: [], total: 12 };

test('maps Staff order requests to the operational cafe path and response DTO', async () => {
  const calls = [];
  const api = createCafeStaffOrderApi(async (path, options) => {
    calls.push({ path, options });
    return [order];
  });

  const result = await api.listStaffOrders({ bucket: 'incoming', limit: 25, offset: 5 });

  assert.equal(calls[0].path, '/cafe/orders?bucket=incoming&limit=25&offset=5');
  assert.equal(calls[0].options.method, 'GET');
  assert.equal(result.length, 1);
  assert.equal(result[0].id, 'order-uuid');
  assert.equal(result[0].status, 'accepted');
});

test('creates walk-in orders with UUID item IDs and quantities using the cookie transport', async () => {
  const calls = [];
  const api = createCafeStaffOrderApi(async (path, options) => {
    calls.push({ path, options });
    return order;
  });

  await api.createWalkInOrder({ customerName: 'Counter guest', notes: '', items: [{ menuItemId: 'item-uuid', quantity: 2 }] });

  assert.equal(calls[0].path, '/cafe/orders/walk-in');
  assert.equal(calls[0].options.method, 'POST');
  assert.deepEqual(calls[0].options.body.items, [{ menuItemId: 'item-uuid', quantity: 2 }]);
});

test('maps details and status updates to operational Staff order paths', async () => {
  const calls = [];
  const api = createCafeStaffOrderApi(async (path, options) => {
    calls.push({ path, options });
    return order;
  });

  await api.getStaffOrder('order-uuid');
  await api.updateStaffOrderStatus('order-uuid', 'preparing');

  assert.equal(calls[0].path, '/cafe/orders/order-uuid');
  assert.equal(calls[1].path, '/cafe/orders/order-uuid/status');
  assert.equal(calls[1].options.method, 'PATCH');
  assert.deepEqual(calls[1].options.body, { status: 'preparing', note: '' });
});

test('maps Staff transport errors without adding another credential mechanism', async () => {
  const api = createCafeStaffOrderApi(async () => { throw Object.assign(new Error('Staff access denied.'), { status: 403 }); });

  await assert.rejects(api.getStaffOrder('order-uuid'), error => error.status === 403 && /access denied/i.test(error.message));
});
