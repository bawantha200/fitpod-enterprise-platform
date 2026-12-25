export const TRANSACTION_STATUS_FILTERS = [
  { value: 'all', label: 'All orders' },
  { value: 'pending', label: 'Pending' },
  { value: 'accepted', label: 'Accepted' },
  { value: 'preparing', label: 'Preparing' },
  { value: 'ready', label: 'Ready' },
  { value: 'completed', label: 'Completed' },
  { value: 'rejected', label: 'Rejected' },
  { value: 'cancelled', label: 'Cancelled' },
];

export const TRANSACTION_ORDER_TYPES = [
  { value: 'all', label: 'All order types' },
  { value: 'mobile', label: 'Customer orders' },
  { value: 'walk_in', label: 'Walk-in orders' },
];

export function combineCafeOrderBuckets(incoming = [], history = []) {
  const unique = new Map();
  for (const order of [...incoming, ...history]) unique.set(order.id, order);
  return [...unique.values()].sort((left, right) => Date.parse(right.createdAt) - Date.parse(left.createdAt));
}

export function filterCafeOrders(orders, { search = '', status = 'all', orderType = 'all' } = {}) {
  const needle = search.trim().toLocaleLowerCase();
  return orders.filter((order) => (status === 'all' || order.status === status)
    && (orderType === 'all' || order.source === orderType)
    && (!needle || [order.orderNumber, order.customerName, ...order.items.map((item) => item.name)]
      .some((value) => String(value ?? '').toLocaleLowerCase().includes(needle))));
}

export function calculateOrderItemsSubtotal(order) {
  return order.items.reduce((total, item) => total + Number(item.unitPrice) * Number(item.quantity), 0);
}

export function getCafeTransactionListState({ available, result, revision }) {
  if (!available) return { available: false, loading: false, orders: [], error: '' };
  if (result?.revision !== revision) return { available: true, loading: true, orders: [], error: '' };
  return { available: true, loading: false, orders: result.orders, error: result.error };
}
