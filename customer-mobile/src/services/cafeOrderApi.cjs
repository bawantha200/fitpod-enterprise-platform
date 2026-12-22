function errorFromResponse(error) {
  const response = error && error.response;
  const apiError = new Error(response?.data?.message || error?.message || 'Could not reach the Café service.');
  apiError.status = response?.status;
  apiError.code = response?.data?.data?.code;
  return apiError;
}

function mapCafeOrder(order) {
  if (!order || typeof order.id !== 'string' || order.orderNumber == null
    || !['mobile', 'walk_in'].includes(order.source) || typeof order.status !== 'string'
    || !Array.isArray(order.items) || !Number.isFinite(Number(order.total))) {
    throw new Error('The Café service returned an invalid order.');
  }
  return {
    id: order.id,
    orderNumber: String(order.orderNumber),
    source: order.source,
    customerName: order.customerName || 'Customer',
    customerId: order.customerId ?? null,
    pickupAt: order.pickupAt ?? null,
    paymentMethod: order.paymentMethod ?? null,
    items: order.items.map((item) => ({
      menuItemId: item.menuItemId,
      name: item.name,
      quantity: Number(item.quantity),
      unitPrice: Number(item.unitPrice),
      categoryId: item.categoryId ?? null,
      imageUrl: item.imageUrl ?? null,
    })),
    note: order.notes ?? '',
    notes: order.notes ?? '',
    total: Number(order.total),
    status: order.status,
    rejectionReason: order.rejectionReason ?? '',
    createdAt: order.createdAt,
    updatedAt: order.updatedAt,
    statusHistory: Array.isArray(order.statusHistory) ? order.statusHistory.map((entry) => ({
      status: entry.status, at: entry.at, note: entry.note ?? '', changedBy: entry.changedBy ?? null,
    })) : [],
  };
}

function unwrap(response) {
  if (response?.data?.success !== true || !Object.hasOwn(response.data, 'data')) {
    throw new Error(response?.data?.message || 'The Café service returned an invalid response.');
  }
  return response.data.data;
}

function createCafeOrderApi(request) {
  if (typeof request !== 'function') throw new TypeError('A Café order request function is required.');
  async function call(path, method = 'GET', options = {}) {
    try {
      return unwrap(await request({ path, method, ...options }));
    } catch (error) {
      if (error?.response) throw errorFromResponse(error);
      throw error;
    }
  }
  async function list(path, params) {
    const result = await call(path, 'GET', { params });
    if (!Array.isArray(result)) throw new Error('The Café service returned an invalid order list.');
    return result.map(mapCafeOrder);
  }
  return {
    createCustomerOrder: async ({ items, pickupAt, note, paymentMethod }) => mapCafeOrder(await call('/orders', 'POST', {
      data: { items, pickupAt, note, paymentMethod },
    })),
    getCustomerOrders: () => list('/orders/my'),
    getCustomerOrder: async (id) => mapCafeOrder(await call(`/orders/${encodeURIComponent(id)}`)),
    listStaffOrders: ({ bucket = 'incoming', status, limit, offset } = {}) => list('/staff/orders', { bucket, status, limit, offset }),
    getStaffOrder: async (id) => mapCafeOrder(await call(`/staff/orders/${encodeURIComponent(id)}`)),
    createWalkInOrder: async ({ items, customerName, customerPhone, notes }) => mapCafeOrder(await call('/staff/orders/walk-in', 'POST', {
      data: { items, customerName, customerPhone, notes },
    })),
    updateStaffOrderStatus: async (id, status, note = '') => mapCafeOrder(await call(`/staff/orders/${encodeURIComponent(id)}/status`, 'PATCH', {
      data: { status, note },
    })),
    listAdminOrders: (filters = {}) => list('/admin/orders', {
      status: filters.status, orderType: filters.orderType, from: filters.from, to: filters.to,
      limit: filters.limit, offset: filters.offset,
    }),
    getAdminOrder: async (id) => mapCafeOrder(await call(`/admin/orders/${encodeURIComponent(id)}`)),
  };
}

module.exports = { createCafeOrderApi, mapCafeOrder, errorFromResponse };
