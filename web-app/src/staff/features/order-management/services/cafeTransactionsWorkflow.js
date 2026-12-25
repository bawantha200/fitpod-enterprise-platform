import { combineCafeOrderBuckets } from '../models/cafeTransactions.js';

export async function loadCafeOrderTransactions(api, signal) {
  const [incoming, history] = await Promise.allSettled([
    api.listStaffOrders({ bucket: 'incoming', limit: 200, offset: 0 }, signal),
    api.listStaffOrders({ bucket: 'history', limit: 200, offset: 0 }, signal),
  ]);
  const failures = [incoming, history].filter((result) => result.status === 'rejected');
  const orders = combineCafeOrderBuckets(
    incoming.status === 'fulfilled' ? incoming.value : [],
    history.status === 'fulfilled' ? history.value : [],
  );
  return {
    orders,
    error: failures.map(({ reason }) => reason?.message || 'Order records could not be loaded.').join(' '),
    authRequired: failures.some(({ reason }) => [401, 403].includes(reason?.status)),
  };
}

export async function loadCafeOrderDetails(api, orderId, signal) {
  try {
    return { order: await api.getStaffOrder(orderId, signal), error: '', authRequired: false };
  } catch (error) {
    return {
      order: null,
      error: error.message || 'Order details could not be loaded.',
      authRequired: [401, 403].includes(error.status),
    };
  }
}
