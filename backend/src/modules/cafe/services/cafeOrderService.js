const repository = require('../repositories/cafeOrderRepository');
const { canonicalStatus } = require('../../payments/services/paymentLifecycle');

const ORDER_STATUSES = ['pending', 'accepted', 'preparing', 'ready', 'completed', 'rejected', 'cancelled'];
const API_ORDER_TYPES = Object.freeze({ WALK_IN: 'walk_in', PRE_ORDER: 'mobile' });
const TRANSITIONS = {
  pending: ['accepted', 'rejected', 'cancelled'],
  accepted: ['preparing', 'cancelled'],
  preparing: ['ready', 'cancelled'],
  ready: ['completed', 'cancelled'],
  completed: [], rejected: [], cancelled: [],
};
const ACTIVE_STATUSES = ['pending', 'accepted', 'preparing', 'ready'];
const HISTORY_STATUSES = ['completed', 'rejected', 'cancelled'];

function fail(message, statusCode = 400) {
  return Object.assign(new Error(message), { statusCode });
}

function orderDto(row) {
  const status = String(row.status || '').toLowerCase();
  const rejectedEntry = status === 'rejected'
    ? [...(row.status_history || [])].reverse().find((entry) => String(entry.status).toLowerCase() === 'rejected')
    : null;
  return {
    id: row.id,
    orderNumber: String(row.order_number),
    source: API_ORDER_TYPES[row.order_type] || String(row.order_type || '').toLowerCase(),
    customerName: row.guest_name || row.account_customer_name || 'Customer',
    customerId: row.account_customer_id || row.customer_id,
    staffId: row.account_staff_user_id || row.staff_id,
    pickupAt: row.pickup_at,
    paymentMethod: row.payment_method,
    legacy: row.legacy === true,
    subtotal: Number(row.order_subtotal_amount ?? row.total_amount),
    discount: Number(row.discount_amount ?? 0),
    cardRefundStatus: row.cardRefundStatus ?? null,
    cardCancellationAvailable: row.cardCancellationAvailable === true,
    paymentStatus: row.payment_status ?? null,
    paymentOutcome: ['PAID','REFUNDED'].includes(row.payment_status) ? 'SUCCESS' : canonicalStatus(row.payment_status),
    paymentReference: row.payment_reference ?? null,
    paidAt: row.paid_at ?? null,
    refundedAt: row.refunded_at ?? null,
    items: (row.items || []).map((item) => ({
      menuItemId: item.item_id,
      name: item.name,
      quantity: Number(item.quantity),
      unitPrice: Number(item.unit_price),
      categoryId: item.category_id,
    })),
    notes: row.notes || '',
    total: Number(row.total_amount),
    status,
    rejectionReason: rejectedEntry?.note || '',
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    statusHistory: (row.status_history || []).map((entry) => ({
      status: String(entry.status || '').toLowerCase(),
      at: entry.created_at,
      note: entry.note || '',
      changedBy: entry.changed_by,
    })),
    promotion: row.promotion_redemption ? {
      promotionId: row.promotion_redemption.promotion_id,
      name: row.promotion_redemption.promotion_name_snapshot,
      promoCode: row.promotion_redemption.promo_code_snapshot,
      discountType: row.promotion_redemption.discount_type_snapshot,
      discountValue: Number(row.promotion_redemption.discount_value_snapshot),
      orderSubtotal: Number(row.promotion_redemption.order_subtotal_amount),
      eligibleSubtotal: Number(row.promotion_redemption.eligible_subtotal_amount),
      discountAmount: Number(row.promotion_redemption.discount_amount),
      finalTotal: Number(row.promotion_redemption.final_total),
      redemptionState: row.promotion_redemption.redemption_state,
      createdAt: row.promotion_redemption.created_at,
      redeemedAt: row.promotion_redemption.redeemed_at,
      releasedAt: row.promotion_redemption.released_at,
    } : null,
  };
}

function normalizeItems(items) {
  if (!Array.isArray(items) || items.length === 0) throw fail('At least one order item is required.');
  const seen = new Set();
  return items.map((line) => {
    const menuItemId = line.menuItemId ?? line.itemId;
    const { quantity } = line;
    if (seen.has(menuItemId)) throw fail('Each menu item may appear only once in an order.');
    seen.add(menuItemId);
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 20) throw fail('Each item quantity must be between 1 and 20.');
    return { menuItemId, quantity };
  });
}

async function createCustomerOrder(customerId, input) {
  const result = await repository.createOrder({
    customerId,
    checkoutKey: input.checkoutKey,
    orderType: 'mobile',
    initialStatus: 'pending',
    promoCode: input.promoCode || null,
    promotionId: input.promotionId || null,
    paymentMethod: input.paymentMethod || null,
    pickupAt: input.pickupAt || null,
    notes: input.notes?.trim() || null,
    items: normalizeItems(input.items).map(({ menuItemId, quantity }) => ({ itemId: menuItemId, quantity })),
  });
  if (result.identityMissing) throw fail('Customer profile was not found for the authenticated account.', 403);
  if (result.unavailable) throw fail('One or more menu items are unavailable. Refresh the menu and try again.', 409);
  return orderDto(result.order);
}

async function createWalkInOrder(staffId, input) {
  const guestName = input.customerName.trim();
  if (!guestName) throw fail('Customer name is required.');
  const result = await repository.createOrder({
    staffId,
    guestName,
    guestPhone: input.customerPhone?.trim() || null,
    orderType: 'walk_in',
    initialStatus: 'accepted',
    promoCode: input.promoCode || null,
    promotionId: input.promotionId || null,
    notes: input.notes?.trim() || null,
    items: normalizeItems(input.items).map(({ menuItemId, quantity }) => ({ itemId: menuItemId, quantity })),
  });
  if (result.identityMissing) throw fail('Staff profile was not found for the authenticated account.', 403);
  if (result.unavailable) throw fail('One or more menu items are unavailable. Refresh the menu and try again.', 409);
  return orderDto(result.order);
}

async function listCustomerOrders(customerId) {
  const rows = await repository.listOrders({ customerId });
  await require('./cafeCardRefund').decorate(rows);
  return rows.map(orderDto);
}

async function getCustomerOrder(customerId, orderId) {
  const order = await repository.findOrder(orderId, { customerId });
  if (!order) throw fail('Order not found.', 404);
  await require('./cafeCardRefund').decorate([order]);
  return orderDto(order);
}

async function listStaffOrders({ bucket = 'incoming', status, limit, offset }) {
  const statuses = bucket === 'incoming' ? ACTIVE_STATUSES : bucket === 'history' ? HISTORY_STATUSES : bucket === 'legacy' ? ORDER_STATUSES : null;
  if (!statuses) throw fail('Invalid order bucket.');
  if (status && !statuses.includes(status)) throw fail(`Status ${status} does not belong to the ${bucket} order list.`);
  return (await repository.listOrders({
    legacy: bucket === 'legacy', incoming: bucket === 'incoming', statuses: status ? undefined : statuses, status, limit, offset,
    oldestFirst: bucket === 'incoming', updatedFirst: bucket === 'history',
  })).map(orderDto);
}

async function getStaffOrder(orderId) {
  const order = await repository.findOrder(orderId);
  if (!order) throw fail('Order not found.', 404);
  return orderDto(order);
}

async function updateStaffStatus(orderId, status, actorId, note = '') {
  if (!ORDER_STATUSES.includes(status)) throw fail('Unsupported order status.');
  if (status === 'cancelled') {
    throw fail('Staff cancellation is unavailable until cancellation and payment handling are agreed.', 403);
  }
  const result = await repository.changeStatus({ orderId, status, actorId, note: note.trim(), transitions: TRANSITIONS });
  if (result.notFound) throw fail('Order not found.', 404);
  if (result.invalidTransition) throw fail(`Order cannot transition from ${result.currentStatus} to ${status}.`, 409);
  return orderDto(result.order);
}

async function listAdminOrders(filters) {
  return (await repository.listOrders(filters)).map(orderDto);
}

async function getAdminOrder(orderId) {
  const order = await repository.findOrder(orderId);
  if (!order) throw fail('Order not found.', 404);
  return orderDto(order);
}

module.exports = {
  ORDER_STATUSES,
  TRANSITIONS,
  normalizeItems,
  createCustomerOrder,
  listCustomerOrders,
  getCustomerOrder,
  listStaffOrders,
  getStaffOrder,
  createWalkInOrder,
  updateStaffStatus,
  listAdminOrders,
  getAdminOrder,
};
