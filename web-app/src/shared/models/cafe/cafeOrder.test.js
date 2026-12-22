import test from 'node:test';
import assert from 'node:assert/strict';
import { getLastUpdated, ORDER_STATUS, ORDER_STATUS_LABELS } from './cafeOrder.js';
import { mapCafeOrder } from '../../services/cafe/cafeOrderApi.js';
import { getPickupSlots, isWithinCafeHours } from './pickupSlots.js';

test('Customer order mapping keeps a newly created order pending and does not invent payment status', () => {
  const order = mapCafeOrder({
    id: 'order-uuid', orderNumber: '701', source: 'mobile', status: 'pending',
    items: [], total: '500',
  });
  assert.equal(order.status, ORDER_STATUS.PENDING);
  assert.equal(Object.hasOwn(order, 'paymentStatus'), false);
  assert.equal(ORDER_STATUS_LABELS[ORDER_STATUS.PENDING], 'New');
});

test('Staff history sorting tolerates legacy orders without status-history rows', () => {
  assert.equal(getLastUpdated({ statusHistory: [], updatedAt: '2026-12-16T10:00:00.000Z', createdAt: '2026-12-15T10:00:00.000Z' }), '2026-12-16T10:00:00.000Z');
  assert.equal(getLastUpdated({ statusHistory: [], createdAt: '2026-12-15T10:00:00.000Z' }), '2026-12-15T10:00:00.000Z');
});

test('pickup slots preserve the Cafe opening window, 15-minute cadence, and lead time', () => {
  const now = new Date(2026, 11, 20, 10, 2, 0);
  const slots = getPickupSlots(now);
  assert.ok(slots.length > 0);
  assert.ok(new Date(slots[0].iso).getTime() >= now.getTime() + 15 * 60 * 1000);
  assert.equal(new Date(slots[0].iso).getMinutes() % 15, 0);
  assert.ok(slots.every(({ iso }) => isWithinCafeHours(iso)));
  for (let index = 1; index < slots.length; index += 1) {
    const previous = new Date(slots[index - 1].iso);
    const current = new Date(slots[index].iso);
    const difference = current.getTime() - previous.getTime();
    if (difference === 15 * 60 * 1000) continue;
    assert.equal(previous.getHours(), 21);
    assert.equal(previous.getMinutes(), 45);
    assert.equal(current.getHours(), 6);
    assert.equal(current.getMinutes(), 0);
  }
});
