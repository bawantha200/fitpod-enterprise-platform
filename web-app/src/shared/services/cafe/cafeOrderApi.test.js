import test from 'node:test';
import assert from 'node:assert/strict';
import { createCafeOrderApi } from './cafeOrderApi.js';

const orderDto = (overrides = {}) => ({
  id: '7d5f2ea6-2e35-4d34-aab0-8d4a82029f2a', orderNumber: 'FC-100', source: 'mobile',
  customerName: 'A Customer', customerId: 'customer-id', staffId: null, pickupAt: null,
  paymentMethod: 'wallet', items: [{ menuItemId: 'c42aef2f-5ca3-4fc4-aea1-7f5611fd369b', name: 'Tea', quantity: 2, unitPrice: 125, categoryId: 'category-id' }],
  notes: 'Less sugar', total: 250, status: 'pending', rejectionReason: '', createdAt: '2026-01-01T10:00:00.000Z',
  updatedAt: '2026-01-01T10:00:00.000Z', statusHistory: [{ status: 'pending', at: '2026-01-01T10:00:00.000Z', note: '', changedBy: 'customer-id' }], ...overrides,
});

test('Customer creation posts menu UUIDs and maps server totals/status without payment claims', async () => {
  const calls = [];
  const api = createCafeOrderApi(async (request) => {
    calls.push(request);
    return { status: 201, data: { success: true, data: orderDto({ total: '250.00' }) } };
  });
  const order = await api.createCustomerOrder({
    items: [{ menuItemId: 'c42aef2f-5ca3-4fc4-aea1-7f5611fd369b', quantity: 2 }],
    paymentMethod: 'wallet', pickupAt: null, note: 'Less sugar',
  });
  assert.equal(calls[0].path, '/orders');
  assert.equal(calls[0].method, 'POST');
  assert.deepEqual(calls[0].data.items, [{ menuItemId: 'c42aef2f-5ca3-4fc4-aea1-7f5611fd369b', quantity: 2 }]);
  assert.equal(order.total, 250);
  assert.equal(order.status, 'pending');
  assert.equal(order.note, 'Less sugar');
  assert.equal(Object.hasOwn(order, 'paymentStatus'), false);
  assert.equal(Object.hasOwn(calls[0].data, 'promoCode'), false);
});

test('Customer creation sends a trimmed promo code and maps the backend promotion snapshot unchanged', async () => {
  const calls = [];
  const api = createCafeOrderApi(async (request) => {
    calls.push(request);
    return { status: 201, data: { success: true, data: orderDto({
      total: '2720.00',
      promotion: {
        name: 'Autumn offer', promoCode: 'SAVE10',
        discountType: 'percentage', discountValue: '10.00', orderSubtotal: '3000.00',
        eligibleSubtotal: '2800.00', discountAmount: '280.00', finalTotal: '2720.00',
        redemptionState: 'reserved', createdAt: '2026-12-22T10:00:00.000Z',
        redeemedAt: null, releasedAt: null,
      },
    }) } };
  });

  const order = await api.createCustomerOrder({
    items: [{ menuItemId: 'menu-uuid', quantity: 1 }], promoCode: '  SAVE10  ',
  });

  assert.equal(calls[0].data.promoCode, 'SAVE10');
  assert.equal(Object.hasOwn(calls[0].data, 'promotionId'), false);
  assert.equal(Object.hasOwn(calls[0].data, 'discountAmount'), false);
  assert.equal(Object.hasOwn(calls[0].data, 'total'), false);
  assert.equal(order.total, 2720);
  assert.deepEqual(order.promotion, {
    name: 'Autumn offer', promoCode: 'SAVE10',
    discountType: 'percentage', discountValue: 10, orderSubtotal: 3000,
    eligibleSubtotal: 2800, discountAmount: 280, finalTotal: 2720,
    redemptionState: 'reserved', createdAt: '2026-12-22T10:00:00.000Z',
    redeemedAt: null, releasedAt: null,
  });
});

test('Customer history and detail use the authenticated order resources', async () => {
  const calls = [];
  const api = createCafeOrderApi(async (request) => {
    calls.push(request);
    const data = request.path === '/orders/my' ? [orderDto()] : orderDto();
    return { data: { success: true, data } };
  });
  assert.equal((await api.getCustomerOrders()).length, 1);
  assert.equal((await api.getCustomerOrder('order/uuid')).id, orderDto().id);
  assert.equal(calls[0].path, '/orders/my');
  assert.equal(calls[1].path, '/orders/order%2Fuuid');
});

test('Admin filters and pagination are passed through and backend failures remain visible', async () => {
  const calls = [];
  const api = createCafeOrderApi(async (request) => {
    calls.push(request);
    return { data: { success: true, data: [] } };
  });
  await api.listAdminOrders({ status: 'pending', orderType: 'walk_in', from: '2026-01-01T00:00:00.000Z', to: '2026-01-02T00:00:00.000Z', limit: 100, offset: 100 });
  assert.equal(calls[0].path, '/admin/orders');
  assert.deepEqual(calls[0].params, { status: 'pending', orderType: 'walk_in', from: '2026-01-01T00:00:00.000Z', to: '2026-01-02T00:00:00.000Z', limit: 100, offset: 100 });

  const failing = createCafeOrderApi(async () => { throw { response: { status: 409, data: { message: 'Invalid transition.' } } }; });
  await assert.rejects(failing.updateStaffOrderStatus('order-id', 'completed'), /Invalid transition\./);
});

test('Staff endpoints create walk-ins, read incoming/history and submit server-validated transitions', async () => {
  const calls = [];
  const api = createCafeOrderApi(async (request) => {
    calls.push(request);
    return { data: { success: true, data: request.path.endsWith('/staff/orders') ? [orderDto()] : orderDto() } };
  });
  await api.listStaffOrders({ bucket: 'incoming', limit: 200, offset: 0 });
  await api.listStaffOrders({ bucket: 'history', limit: 200, offset: 0 });
  await api.createWalkInOrder({ customerName: 'Walk-in', notes: 'No ice', items: [{ menuItemId: 'menu-uuid', quantity: 1 }] });
  await api.updateStaffOrderStatus(orderDto().id, 'accepted', '');
  assert.deepEqual(calls.map(({ path, method }) => [path, method]), [
    ['/staff/orders', 'GET'], ['/staff/orders', 'GET'], ['/staff/orders/walk-in', 'POST'],
    [`/staff/orders/${orderDto().id}/status`, 'PATCH'],
  ]);
  assert.equal(calls[0].params.bucket, 'incoming');
  assert.equal(calls[1].params.bucket, 'history');
  assert.deepEqual(calls[2].data, { items: [{ menuItemId: 'menu-uuid', quantity: 1 }], customerName: 'Walk-in', customerPhone: undefined, notes: 'No ice' });
  assert.deepEqual(calls[3].data, { status: 'accepted', note: '' });
});

test('Staff walk-in creation sends an optional trimmed promo code without sending a discount or total', async () => {
  const calls = [];
  const api = createCafeOrderApi(async (request) => {
    calls.push(request);
    return { data: { success: true, data: orderDto({ source: 'walk_in' }) } };
  });

  await api.createWalkInOrder({
    customerName: 'Walk-in', notes: '', items: [{ menuItemId: 'menu-uuid', quantity: 1 }], promoCode: ' SAVE10 ',
  });

  assert.deepEqual(calls[0].data, {
    items: [{ menuItemId: 'menu-uuid', quantity: 1 }], customerName: 'Walk-in',
    customerPhone: undefined, notes: '', promoCode: 'SAVE10',
  });
  assert.equal(Object.hasOwn(calls[0].data, 'discountAmount'), false);
  assert.equal(Object.hasOwn(calls[0].data, 'total'), false);
});

test('the adapter delegates requests to its injected authenticated Café transport', async () => {
  const sessionRequests = [];
  const session = { request: async (options) => {
    sessionRequests.push(options);
    return { data: { success: true, data: [] } };
  } };
  const api = createCafeOrderApi((options) => session.request({ ...options, namespace: 'cafe' }));
  await api.listAdminOrders({ limit: 101, offset: 0 });
  assert.equal(sessionRequests[0].namespace, 'cafe');
  assert.equal(sessionRequests[0].path, '/admin/orders');
  assert.equal(sessionRequests[0].params.limit, 101);
});
