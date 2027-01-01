const uuid = value => typeof value === 'string' &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
const named = value => typeof value === 'string' && value.trim().length > 0;
const record = value => value !== null && typeof value === 'object' && !Array.isArray(value);

function isBackendTimestamp(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value)) return false;
  const date = new Date(value);
  // Reject dates and times JavaScript normalizes, such as February 30 or 24:00.
  return Number.isFinite(date.getTime()) && date.toISOString() === value;
}

function cents(value) {
  if (!Number.isFinite(value) || value < 0 || value >= 100000000 ||
      !/^\d+(\.\d{1,2})?$/.test(String(value))) {
    throw new Error('Invalid walk-in amount.');
  }
  return BigInt(Math.round(value * 100));
}

function matchesPromotion(promo, code, subtotal, discount, total) {
  if (!code) return promo === null && discount === 0n;
  if (!record(promo) || !named(promo.name) ||
      !named(promo.promoCode) || promo.promoCode.trim().toLowerCase() !== code.toLowerCase() ||
      promo.redemptionState !== 'redeemed' || cents(promo.orderSubtotal) !== subtotal ||
      cents(promo.discountAmount) !== discount || cents(promo.finalTotal) !== total) return false;
  const eligible = cents(promo.eligibleSubtotal);
  const value = cents(promo.discountValue);
  if (!eligible || eligible > subtotal || !value) return false;
  if (promo.discountType === 'percentage') {
    return value <= 10000n && discount === (eligible * value + 5000n) / 10000n;
  }
  return promo.discountType === 'fixed_amount' && discount === (value < eligible ? value : eligible);
}

// Check the raw creation DTO before shared defaults or Number() can hide missing data.
// The server assigns both order identifiers. Neither identifies the local attempt.
export function matchesWalkInResponse(order, submitted, staffId) {
  // The shared mapper omits promotionId, so verify it on the wire only.
  if (order?.promotion !== null && !uuid(order?.promotion?.promotionId)) return false;
  return matchesWalkInSale(order, submitted, staffId);
}

export function matchesWalkInSale(order, submitted, staffId) {
  if (!record(order) || !uuid(staffId) || order.staffId !== staffId ||
      order.source !== 'walk_in' || order.status !== 'accepted' || !uuid(order.id) || order.id[14] !== '4' ||
      typeof order.orderNumber !== 'string' || !/^[1-9]\d{0,18}$/.test(order.orderNumber) ||
      BigInt(order.orderNumber) > 9223372036854775807n ||
      order.customerId !== null || !named(order.customerName) || order.customerName !== submitted.customerName.trim() ||
      !isBackendTimestamp(order.createdAt) ||
      (order.promotion !== null && order.promotion?.createdAt !== order.createdAt) ||
      !Array.isArray(order.statusHistory) || order.statusHistory.length !== 1 ||
      !record(order.statusHistory[0]) || order.statusHistory[0].status !== 'accepted' ||
      order.statusHistory[0].changedBy !== staffId || order.statusHistory[0].at !== order.createdAt ||
      typeof order.notes !== 'string' || order.notes !== (submitted.notes ?? '').trim() ||
      !Array.isArray(order.items) || !order.items.length || order.items.length !== submitted.items.length) return false;

  const remaining = new Map(submitted.items.map(line => [line.menuItemId, line.quantity]));
  if (remaining.size !== submitted.items.length) return false;
  let sum = 0n;
  for (const line of order.items) {
    if (!record(line) || !uuid(line.menuItemId) || !uuid(line.categoryId) || !named(line.name) ||
        !Number.isSafeInteger(line.quantity) || line.quantity < 1 || line.quantity > 20 ||
        remaining.get(line.menuItemId) !== line.quantity) return false;
    const price = cents(line.unitPrice);
    if (!price) return false;
    sum += price * BigInt(line.quantity);
    remaining.delete(line.menuItemId);
  }
  const discount = cents(order.discount);
  const total = cents(order.total);
  return !remaining.size && sum === cents(order.subtotal) && sum === discount + total &&
    matchesPromotion(order.promotion, submitted.promoCode, sum, discount, total);
}
