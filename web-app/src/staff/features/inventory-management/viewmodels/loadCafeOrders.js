import cafeOrders from '../../order-management/services/cafeStaffOrderApi.js';

export async function loadCafeOrders(signal) {
  const orders = new Map();
  for (let offset = 0; ; offset += 200) {
    const batch = await cafeOrders.listStaffOrders({
      bucket: 'history', status: 'completed', limit: 200, offset,
    }, signal);
    for (const order of batch) {
      if (order.status !== 'completed') continue;
      const completedAt = order.statusHistory.findLast(entry => entry.status === 'completed')?.at ?? null;
      orders.set(order.id, { ...order, completedAt });
    }
    if (batch.length < 200) break;
  }
  return [...orders.values()].sort((a, b) => (Date.parse(b.completedAt) || 0) - (Date.parse(a.completedAt) || 0));
}
