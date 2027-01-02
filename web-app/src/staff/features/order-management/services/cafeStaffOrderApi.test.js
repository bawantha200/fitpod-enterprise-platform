import test from 'node:test';
import assert from 'node:assert/strict';
import { createCafeStaffOrderApi } from './cafeStaffOrderApi.js';

const staff = '11111111-1111-4111-8111-111111111111';
const menuItemId = '22222222-2222-4222-8222-222222222222';
const createdAt = '2026-12-22T10:00:00.000Z';
const receipt = {
  createdAt, customerId: null, statusHistory: [{ status: 'accepted', changedBy: staff, at: createdAt }],
  id: '33333333-3333-4333-8333-333333333333', staffId: staff, orderNumber: '1042',
  customerName: 'Counter guest', notes: '', source: 'walk_in', status: 'accepted',
  items: [{ menuItemId, categoryId: '44444444-4444-4444-8444-444444444444', name: 'Tea', quantity: 2, unitPrice: 500 }],
  subtotal: 1000, total: 1000, discount: 0, promotion: null,
};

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
    return receipt;
  }, staff);

  await api.createWalkInOrder({ customerName: 'Counter guest', notes: '', items: [{ menuItemId, quantity: 2 }] });

  assert.equal(calls[0].path, '/cafe/orders/walk-in');
  assert.equal(calls[0].options.method, 'POST');
  assert.deepEqual(calls[0].options.body.items, [{ menuItemId, quantity: 2 }]);
  assert.equal(Object.hasOwn(calls[0].options.body, 'promoCode'), false);
});

test('creates walk-in orders with the entered promo code through the same cookie transport', async () => {
  const calls = [];
  const api = createCafeStaffOrderApi(async (path, options) => {
    calls.push({ path, options });
    return { ...receipt, total: 850, discount: 150, promotion: {
      promotionId: '55555555-5555-4555-8555-555555555555', name: 'Sale', promoCode: 'SAVE10',
      createdAt, discountType: 'fixed_amount', discountValue: 150, redemptionState: 'redeemed',
      orderSubtotal: 1000, eligibleSubtotal: 1000, discountAmount: 150, finalTotal: 850,
    } };
  }, staff);

  const result = await api.createWalkInOrder({
    customerName: 'Counter guest', notes: '', promoCode: ' SAVE10 ',
    items: [{ menuItemId, quantity: 2 }],
  });

  assert.equal(calls[0].path, '/cafe/orders/walk-in');
  assert.equal(calls[0].options.body.promoCode, 'SAVE10');
  assert.equal(Object.hasOwn(calls[0].options.body, 'discountAmount'), false);
  assert.equal(result.total, 850);
  assert.equal(result.promotion.promoCode, 'SAVE10');
  assert.equal(result.promotion.discountAmount, 150);
  assert.equal(result.promotion.finalTotal, 850);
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

test('Staff adapter preserves backend promo-code validation errors', async () => {
  const api = createCafeStaffOrderApi(async () => {
    throw Object.assign(new Error('Promotion redemption limit has been reached.'), { status: 409 });
  });

  await assert.rejects(api.createWalkInOrder({ customerName: 'Counter guest', items: [{ menuItemId, quantity: 1 }], promoCode: 'SAVE10' }),
    error => error.status === 409 && /redemption limit/.test(error.message));
});
