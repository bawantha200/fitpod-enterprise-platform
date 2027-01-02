import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateOrderItemsSubtotal,
  combineCafeOrderBuckets,
  filterCafeOrders,
  getCafeTransactionListState,
} from './cafeTransactions.js';
import { getStaffNavigation, staffFeatures } from '../../../staffMenu.js';

const order = (id, overrides = {}) => ({
  id,
  orderNumber: id,
  customerName: 'Customer',
  source: 'mobile',
  status: 'completed',
  createdAt: '2026-12-22T10:00:00.000Z',
  items: [{ name: 'Smoothie', quantity: 2, unitPrice: 450 }],
  total: 900,
  ...overrides,
});

test('combines Staff order buckets without duplicates and sorts newest first', () => {
  const merged = combineCafeOrderBuckets(
    [order('new', { status: 'pending', createdAt: '2026-12-23T10:00:00.000Z' })],
    [order('old'), order('new', { status: 'accepted', createdAt: '2026-12-23T10:00:00.000Z' })],
  );
  assert.deepEqual(merged.map(({ id }) => id), ['new', 'old']);
  assert.equal(merged[0].status, 'accepted');
});

test('filters actual order DTO fields by status, source and searchable order/customer/item data', () => {
  const orders = [
    order('101', { orderNumber: '101', status: 'completed' }),
    order('102', { orderNumber: '102', status: 'pending', source: 'walk_in', customerName: 'Mira' }),
  ];
  assert.deepEqual(filterCafeOrders(orders, { status: 'pending', orderType: 'walk_in' }).map(({ id }) => id), ['102']);
  assert.deepEqual(filterCafeOrders(orders, { search: 'smoothie' }).map(({ id }) => id), ['101', '102']);
  assert.deepEqual(filterCafeOrders(orders, { search: 'mira' }).map(({ id }) => id), ['102']);
});

test('calculates the displayed item subtotal from order line snapshots', () => {
  const value = order('103', { items: [
    { name: 'Shake', quantity: 2, unitPrice: 450 },
    { name: 'Bar', quantity: 1, unitPrice: 250 },
  ] });
  assert.equal(calculateOrderItemsSubtotal(value), 1150);
  assert.equal(calculateOrderItemsSubtotal(order('empty', { items: [] })), 0);
});

test('Fulfillment staff can view live orders without gaining access to transactions and receipts', () => {
  const feature = staffFeatures.find(({ id }) => id === 'cafe-transactions');
  const fulfillment = ['cafe.orders.read', 'cafe.orders.prepare', 'cafe.orders.mark_ready', 'cafe.orders.complete'];
  const [fulfillmentGroup] = getStaffNavigation(fulfillment);
  assert.ok(fulfillmentGroup.features.some(({ id }) => id === 'cafe-orders'));
  assert.ok(!fulfillmentGroup.features.includes(feature));
  const cafeGroup = getStaffNavigation([...fulfillment, 'operations.cafe_reports.read']).find(({ id }) => id === 'cafe');
  assert.ok(cafeGroup.features.some(({ id, label }) => id === 'cafe-transactions' && label === 'Transactions'));
});

test('order status filters do not use or invent a payment status', () => {
  const order = {
    ...({ id: '104', orderNumber: '104', customerName: 'Customer', source: 'mobile', createdAt: '2026-12-22T10:00:00Z', total: 900, items: [] }),
    status: 'accepted',
    paymentMethod: 'wallet',
  };
  assert.deepEqual(filterCafeOrders([order], { status: 'accepted' }), [order]);
  assert.deepEqual(filterCafeOrders([order], { status: 'pending' }), []);
  assert.equal(Object.hasOwn(order, 'paymentStatus'), false);
});

test('list UI state distinguishes unavailable, loading, empty success and error results', () => {
  assert.deepEqual(getCafeTransactionListState({ available: false, result: null, revision: 0 }), {
    available: false, loading: false, orders: [], error: '',
  });
  assert.deepEqual(getCafeTransactionListState({ available: true, result: null, revision: 0 }), {
    available: true, loading: true, orders: [], error: '',
  });
  assert.deepEqual(getCafeTransactionListState({ available: true, result: { revision: 1, orders: [], error: '' }, revision: 1 }), {
    available: true, loading: false, orders: [], error: '',
  });
  assert.deepEqual(getCafeTransactionListState({ available: true, result: { revision: 2, orders: [], error: 'Feed unavailable' }, revision: 2 }), {
    available: true, loading: false, orders: [], error: 'Feed unavailable',
  });
});
