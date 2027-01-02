import { staffRequest } from '../../../auth/staffApi.js';

export async function loadCafeOrders(signal) {
  const orders = new Map();
  for (let offset = 0; ; offset += 200) {
    const batch = await staffRequest('/inventory/samples/cafe-orders?offset=' + offset, {signal});
    if (!Array.isArray(batch)) throw new Error('Invalid completed order list');
    for (const order of batch) {
      if (order.status === 'completed') orders.set(order.id, order);
    }
    if (batch.length < 200) break;
  }
  return [...orders.values()].sort((a, b) => (Date.parse(b.completedAt) || 0) - (Date.parse(a.completedAt) || 0));
}
