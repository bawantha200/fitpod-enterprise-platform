export class CafeOrderApiError extends Error {
  constructor(message, { status, code } = {}) {
    super(message);
    this.name = 'CafeOrderApiError';
    this.status = status;
    this.code = code;
  }
}
function unwrap(response) {
  const body = response?.data;
  if (body?.success !== true || !Object.hasOwn(body, 'data')) {
    throw new CafeOrderApiError(body?.message || 'The Café service returned an invalid response.', { status: response?.status });
  }
  return body.data;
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

export function mapCafeOrder(order, allowFulfillment = false) {
  const fulfillment = allowFulfillment === true && order?.financialDetails === false;
  if (!order || typeof order.id !== 'string' || order.orderNumber == null
    || !['mobile', 'walk_in'].includes(order.source) || typeof order.status !== 'string'
    || !Array.isArray(order.items) || (!fulfillment && (order.total == null || order.total === '' || !Number.isFinite(Number(order.total))))) {
    throw new CafeOrderApiError('The Café service returned an invalid order.');
  }
  return {
    id: order.id,
    orderNumber: String(order.orderNumber),
    source: order.source,
    customerName: order.customerName || 'Customer',
    customerId: order.customerId ?? null,
    staffId: order.staffId ?? null,
    pickupAt: order.pickupAt ?? null,
    cardCancellationAvailable: order.cardCancellationAvailable === true,
    cardRefundStatus: order.status === 'cancelled' && order.paymentMethod === 'online' &&
      paymentEvidence(order).paymentStatus === 'PAID' && ['REFUND_REQUESTED','REFUND_PENDING',
        'REFUND_PROCESSING','REFUND_PROCESSED','REFUND_FAILED'].includes(order.cardRefundStatus)
      ? order.cardRefundStatus : null,
    legacy: order.legacy === true,
    subtotal: fulfillment ? undefined : Number(order.subtotal ?? order.total),
    discount: Number(order.discount ?? 0),
    paymentMethod: order.paymentMethod ?? null,
    ...paymentEvidence(order),
    items: order.items.map((item) => ({
      menuItemId: item.menuItemId,
      name: item.name,
      quantity: Number(item.quantity),
      unitPrice: fulfillment ? undefined : Number(item.unitPrice),
      categoryId: item.categoryId ?? null,
      imageUrl: item.imageUrl ?? null,
    })),
    note: order.notes ?? '',
    notes: order.notes ?? '',
    total: fulfillment ? undefined : Number(order.total),
    promotion: order.promotion ? {
      name: order.promotion.name ?? '',
      promoCode: order.promotion.promoCode ?? null,
      discountType: order.promotion.discountType,
      discountValue: Number(order.promotion.discountValue),
      orderSubtotal: Number(order.promotion.orderSubtotal),
      eligibleSubtotal: Number(order.promotion.eligibleSubtotal),
      discountAmount: Number(order.promotion.discountAmount),
      finalTotal: Number(order.promotion.finalTotal),
      redemptionState: order.promotion.redemptionState,
      createdAt: order.promotion.createdAt,
      redeemedAt: order.promotion.redeemedAt ?? null,
      releasedAt: order.promotion.releasedAt ?? null,
    } : null,
    status: order.status,
    rejectionReason: order.rejectionReason ?? '',
    createdAt: order.createdAt,
    updatedAt: order.updatedAt,
    statusHistory: Array.isArray(order.statusHistory) ? order.statusHistory.map((entry) => ({
      status: entry.status,
      at: entry.at,
      note: entry.note ?? '',
      changedBy: entry.changedBy ?? null,
    })) : [],
  };
}

export function createCafeOrderApi(request) {
  if (typeof request !== 'function') throw new TypeError('A Cafe order request function is required.');

  async function call(path, method = 'GET', { data, params, signal } = {}) {
    try {
      return unwrap(await request({ path, method, ...(data === undefined ? {} : { data }), ...(params ? { params } : {}), signal }));
    } catch (error) {
      if (error instanceof CafeOrderApiError) throw error;
      const response = error?.response;
      throw new CafeOrderApiError(response?.data?.message || error?.message || 'Could not reach the Café service.', {
        status: response?.status ?? error?.status,
        code: response?.data?.data?.code ?? error?.code,
      });
    }
  }

  const mapList = async (path, params, signal) => {
    const data = await call(path, 'GET', { params, signal });
    if (!Array.isArray(data)) throw new CafeOrderApiError('The Café service returned an invalid order list.');
    return data.map(order => mapCafeOrder(order, path.startsWith('/staff/')));
  };

  return {
    cancelCustomerOrder: async ({ id, paymentMethod, paymentReference, paymentStatus, total }, reason) =>
      mapCafeOrder(await call('/orders/' + encodeURIComponent(id) + '/cancel', 'POST', {
        data: { paymentMethod, paymentReference, paymentStatus, total, reason },
      })),
    payment: (id, previous, action, contactPhone) => call('/orders/' + encodeURIComponent(id) + '/payment', 'POST', {
      data: { previous, action, channel: 'web', ...(action === 'pay' && contactPhone ? { contactPhone } : {}) },
    }),
    createCustomerOrder: async ({ items, pickupAt, note, paymentMethod, checkoutKey, promoCode }, signal) => mapCheckoutOrder(await call('/orders', 'POST', {
      data: { items, pickupAt, note, paymentMethod, ...(promoCode?.trim() ? {promoCode:promoCode.trim()} : {}), ...(checkoutKey ? { checkoutKey } : {}) }, signal,
    })),
    getCustomerOrders: (signal) => mapList('/orders/my', undefined, signal),
    getCustomerOrder: async (orderId, signal) => mapCheckoutOrder(await call(`/orders/${encodeURIComponent(orderId)}`, 'GET', { signal })),
    listStaffOrders: ({ bucket = 'incoming', status, limit, offset } = {}, signal) => mapList('/staff/orders', {
      bucket, status, limit, offset,
    }, signal),
    getStaffOrder: async (orderId, signal) => mapCafeOrder(await call(`/staff/orders/${encodeURIComponent(orderId)}`, 'GET', { signal }), true),
    createWalkInOrder: async ({ items, customerName, customerPhone, notes, promoCode }, signal) => mapCafeOrder(await call('/staff/orders/walk-in', 'POST', {
      data: { items, customerName, customerPhone, notes,
        ...(typeof promoCode === 'string' && promoCode.trim() ? { promoCode: promoCode.trim() } : {}) }, signal,
    })),
    updateStaffOrderStatus: async (orderId, status, note = '', signal) => mapCafeOrder(await call(`/staff/orders/${encodeURIComponent(orderId)}/status`, 'PATCH', {
      data: { status, note }, signal,
    }), true),
    listAdminOrders: (filters = {}, signal) => mapList('/admin/orders', {
      status: filters.status,
      orderType: filters.orderType,
      from: filters.from,
      to: filters.to,
      limit: filters.limit,
      offset: filters.offset,
    }, signal),
    getAdminOrder: async (orderId, signal) => mapCafeOrder(await call(`/admin/orders/${encodeURIComponent(orderId)}`, 'GET', { signal })),
  };
}
