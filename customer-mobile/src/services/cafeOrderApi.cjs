function errorFromResponse(error) {
  const response = error && error.response;
  const apiError = new Error(response?.data?.message || error?.message || 'Could not reach the Café service.');
  apiError.status = response?.status;
  apiError.code = response?.data?.data?.code;
  return apiError;
}

// Reject lossy or non-numeric inputs before the general DTO mapper coerces them.
function mapCheckoutOrder(order) {
  const decimal = value => {
    if (typeof value === 'number') return Number.isFinite(value) && value >= 0;
    if (typeof value !== 'string' || !/^\d+(?:\.\d+)?$/.test(value)) return false;
    const canonical = value.replace(/^0+(?=\d)/,'').replace(/(\.\d*?)0+$/,'$1').replace(/\.$/,'');
    return String(Number(value)) === canonical;
  };
  if (!decimal(order?.total) || (order.subtotal !== undefined && !decimal(order.subtotal)) ||
      (order.discount !== undefined && !decimal(order.discount)) ||
      !Array.isArray(order.items) || order.items.some(item =>
        !Number.isSafeInteger(item?.quantity) || !decimal(item.unitPrice))) {
    throw new Error('Invalid checkout amounts');
  }
  return mapCafeOrder(order);
}

function paymentEvidence(order) {
  const status = order.paymentStatus;
  if (!['PENDING','FAILED','PAID','REFUNDED','CANCELLED','EXPIRED'].includes(status)) return {};
  const reference = /^C[FWM]-[0-9a-f]{32}$/.test(order.paymentReference) ? order.paymentReference : null;
  if (['PAID','REFUNDED'].includes(status) && (!reference || !Number.isFinite(Date.parse(order.paidAt)))) return {};
  if (status === 'REFUNDED' && !Number.isFinite(Date.parse(order.refundedAt))) return {};
  return {
    paymentStatus: status, paymentOutcome: ['PAID','REFUNDED'].includes(status) ? 'SUCCESS' : status, paymentReference: reference,
    paidAt: order.paidAt ?? null, refundedAt: order.refundedAt ?? null,
  };
}

function mapCafeOrder(order) {
  if (!order || typeof order.id !== 'string' || order.orderNumber == null
    || !['mobile', 'walk_in'].includes(order.source) || typeof order.status !== 'string'
    || !Array.isArray(order.items) || order.total == null || order.total === '' || !Number.isFinite(Number(order.total))) {
    throw new Error('The Café service returned an invalid order.');
  }
  return {
    id: order.id,
    orderNumber: String(order.orderNumber),
    source: order.source,
    customerName: order.customerName || 'Customer',
    customerId: order.customerId ?? null,
    pickupAt: order.pickupAt ?? null,
    cardCancellationAvailable: order.cardCancellationAvailable === true,
    cardRefundStatus: order.status === 'cancelled' && order.paymentMethod === 'online' &&
      paymentEvidence(order).paymentStatus === 'PAID' && ['REFUND_REQUESTED','REFUND_PENDING',
        'REFUND_PROCESSING','REFUND_PROCESSED','REFUND_FAILED'].includes(order.cardRefundStatus)
      ? order.cardRefundStatus : null,
    legacy: order.legacy === true,
    subtotal: Number(order.subtotal ?? order.total),
    discount: Number(order.discount ?? 0),
    paymentMethod: order.paymentMethod ?? null,
    ...paymentEvidence(order),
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
    cancelCustomerOrder: async ({ id, paymentMethod, paymentReference, paymentStatus, total }, reason) =>
      mapCafeOrder(await call('/orders/' + encodeURIComponent(id) + '/cancel', 'POST', {
        data: { paymentMethod, paymentReference, paymentStatus, total, reason },
      })),
    payment: (id, previous, action, contactPhone) => call('/orders/' + encodeURIComponent(id) + '/payment', 'POST', {
      data: { previous, action, channel: 'mobile', ...(action === 'pay' && contactPhone ? { contactPhone } : {}) },
    }),
    createCustomerOrder: async ({ items, pickupAt, note, paymentMethod, checkoutKey, promoCode }) => mapCheckoutOrder(await call('/orders', 'POST', {
      data: { items, pickupAt, note, paymentMethod, ...(promoCode ? {promoCode} : {}), ...(checkoutKey ? { checkoutKey } : {}) },
    })),
    getCustomerOrders: () => list('/orders/my'),
    getCustomerOrder: async (id) => mapCheckoutOrder(await call(`/orders/${encodeURIComponent(id)}`)),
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
