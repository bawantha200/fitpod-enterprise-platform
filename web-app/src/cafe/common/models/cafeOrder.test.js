import test from 'node:test';
import assert from 'node:assert/strict';
import { getLastUpdated, ORDER_STATUS, ORDER_STATUS_LABELS } from './cafeOrder.js';
import { mapCafeOrder } from '../services/cafeOrderApi.js';
import { ORDER_STATUS_PILLS } from '../../customer/models/customerOrder.js';

test('Customer order mapping keeps a newly created order pending and does not invent payment status', () => {
  const order = mapCafeOrder({
    id: 'order-uuid', orderNumber: '701', source: 'mobile', status: 'pending',
    items: [], total: '500',
  });
  assert.equal(order.status, ORDER_STATUS.PENDING);
  assert.equal(Object.hasOwn(order, 'paymentStatus'), false);
  assert.equal(ORDER_STATUS_LABELS[ORDER_STATUS.PENDING], 'New');
  assert.equal(ORDER_STATUS_PILLS[ORDER_STATUS.PENDING].label, 'Received');
});

test('Staff history sorting tolerates legacy orders without status-history rows', () => {
  assert.equal(getLastUpdated({ statusHistory: [], updatedAt: '2026-12-16T10:00:00.000Z', createdAt: '2026-12-15T10:00:00.000Z' }), '2026-12-16T10:00:00.000Z');
  assert.equal(getLastUpdated({ statusHistory: [], createdAt: '2026-12-15T10:00:00.000Z' }), '2026-12-15T10:00:00.000Z');
});
