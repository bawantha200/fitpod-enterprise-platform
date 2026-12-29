const repository = require('../repositories/cafePromotionRepository');

function fail(message, statusCode = 400) {
  return Object.assign(new Error(message), { statusCode });
}

function uniqueIds(value, field) {
  if (!Array.isArray(value)) throw fail(`${field} must be an array.`);
  const ids = value.map((id) => String(id).toLowerCase());
  if (new Set(ids).size !== ids.length) throw fail(`${field} cannot contain duplicates.`);
  return ids;
}

function normalizePromotion(input, { preserveActiveWhenOmitted = false } = {}) {
  if (input.isActive !== undefined && typeof input.isActive !== 'boolean') {
    throw fail('isActive must be a boolean.');
  }
  const productIds = uniqueIds(input.productIds ?? [], 'productIds');
  const categoryIds = uniqueIds(input.categoryIds ?? [], 'categoryIds');
  const customerIds = uniqueIds(input.customerIds ?? [], 'customerIds');
  const promoCode = input.promoCode == null || String(input.promoCode).trim() === ''
    ? null : String(input.promoCode).trim();
  const startsAt = new Date(input.startsAt);
  const endsAt = new Date(input.endsAt);

  if (!['percentage', 'fixed_amount'].includes(input.discountType)) {
    throw fail('discountType must be percentage or fixed_amount.');
  }
  const discountValue = Number(input.discountValue);
  if (!Number.isFinite(discountValue) || discountValue <= 0
      || (input.discountType === 'percentage' && discountValue > 100)) {
    throw fail('discountValue is outside the allowed range.');
  }
  if (!/^\d+(?:\.\d{1,2})?$/.test(String(input.discountValue))) {
    throw fail('discountValue must have no more than two decimal places.');
  }
  if (!['all_items', 'selected_targets'].includes(input.eligibilityScope)) {
    throw fail('eligibilityScope must be all_items or selected_targets.');
  }
  if (!['all_customers', 'selected_customers'].includes(input.audienceType)) {
    throw fail('audienceType must be all_customers or selected_customers.');
  }
  if (input.eligibilityScope === 'all_items' && (productIds.length || categoryIds.length)) {
    throw fail('An all_items promotion cannot include product or category targets.');
  }
  if (input.eligibilityScope === 'selected_targets' && !productIds.length && !categoryIds.length) {
    throw fail('A selected_targets promotion requires at least one product or category target.');
  }
  if (input.audienceType === 'all_customers' && customerIds.length) {
    throw fail('An all_customers promotion cannot include selected customer targets.');
  }
  if (input.audienceType === 'selected_customers' && !customerIds.length) {
    throw fail('A selected_customers promotion requires at least one customer.');
  }
  if (!input.name || !String(input.name).trim()) throw fail('Promotion name is required.');
  if (!Number.isFinite(startsAt.getTime()) || !Number.isFinite(endsAt.getTime()) || endsAt <= startsAt) {
    throw fail('Promotion end time must be after its start time.');
  }
  if (!input.timezoneName || !String(input.timezoneName).trim()) throw fail('timezoneName is required.');
  try {
    new Intl.DateTimeFormat('en', { timeZone: input.timezoneName }).format(startsAt);
  } catch {
    throw fail('timezoneName must be a valid configured timezone.');
  }

  const optionalLimit = (value, field) => {
    if (value == null || value === '') return null;
    const parsed = Number(value);
    if (!Number.isInteger(parsed) || parsed < 1) throw fail(`${field} must be a positive integer or null.`);
    return parsed;
  };

  return {
    name: String(input.name).trim(),
    description: input.description == null ? null : String(input.description).trim() || null,
    promoCode,
    discountType: input.discountType,
    discountValue,
    eligibilityScope: input.eligibilityScope,
    audienceType: input.audienceType,
    startsAt: startsAt.toISOString(),
    endsAt: endsAt.toISOString(),
    timezoneName: String(input.timezoneName).trim(),
    maxRedemptions: optionalLimit(input.maxRedemptions, 'maxRedemptions'),
    perCustomerLimit: optionalLimit(input.perCustomerLimit, 'perCustomerLimit'),
    isActive: input.isActive === undefined && preserveActiveWhenOmitted
      ? null : input.isActive === true,
    productIds,
    categoryIds,
    customerIds,
  };
}

function decimalParts(value) {
  const match = String(value).match(/^(\d+)(?:\.(\d+))?$/);
  if (!match) throw fail('A database price or promotion value is invalid.', 500);
  return { whole: match[1], fraction: match[2] || '' };
}

function sumCents(lines) {
  const parsed = lines.map((line) => ({
    ...line,
    decimal: decimalParts(line.menuItem.selling_price),
  }));
  const scale = Math.max(2, ...parsed.map((line) => line.decimal.fraction.length));
  const factor = 10n ** BigInt(scale);
  const units = parsed.reduce((total, line) => {
    const value = BigInt(line.decimal.whole) * factor
      + BigInt((line.decimal.fraction + '0'.repeat(scale)).slice(0, scale));
    return total + value * BigInt(line.quantity);
  }, 0n);
  const centsFactor = 10n ** BigInt(scale - 2);
  const quotient = units / centsFactor;
  const remainder = units % centsFactor;
  return quotient + (remainder * 2n >= centsFactor ? 1n : 0n);
}

function valueToCents(value) {
  const parts = decimalParts(value);
  const fraction = (parts.fraction + '00').slice(0, 2);
  const extra = parts.fraction.slice(2);
  let cents = BigInt(parts.whole) * 100n + BigInt(fraction || '0');
  if (extra && extra[0] >= '5') cents += 1n;
  return cents;
}

function centsToAmount(cents) {
  if (cents < 0n || cents >= 1000000000000n) throw fail('Promotion order total exceeds the supported amount.');
  return `${cents / 100n}.${String(cents % 100n).padStart(2, '0')}`;
}

async function prepareOrderPromotion(client, {
  promotionId, promoCode, customerProfileId, items, initialStatus, restricted = false,
}) {
  if (!promotionId && !promoCode) return null;
  if (promotionId && promoCode) throw fail('Provide either promotionId or promoCode, not both.');

  const promotion = await repository.lockPromotionForOrder(client, { promotionId, promoCode }, restricted);
  if (!promotion) throw fail('Promotion was not found or is unavailable.', 409);
  if (!promotion.is_active) throw fail('Promotion is inactive.', 409);
  const now = new Date(promotion.database_now || Date.now());
  if (!(new Date(promotion.starts_at) <= now && now < new Date(promotion.ends_at))) {
    throw fail('Promotion is outside its configured time window.', 409);
  }

  const targets = await repository.getTargetsForOrder(client, promotion.id);
  if (promotion.eligibility_scope === 'all_items') {
    if (targets.productIds.size || targets.categoryIds.size) {
      throw fail('Promotion target configuration is inconsistent.', 409);
    }
  } else if (promotion.eligibility_scope === 'selected_targets') {
    if (!targets.productIds.size && !targets.categoryIds.size) {
      throw fail('Promotion has no selected product or category targets.', 409);
    }
  } else {
    throw fail('Promotion eligibility configuration is invalid.', 409);
  }

  if (promotion.audience_type === 'selected_customers') {
    if (!customerProfileId || !targets.customerIds.has(customerProfileId)) {
      throw fail('Promotion is not available for this customer.', 409);
    }
  } else if (promotion.audience_type !== 'all_customers' || targets.customerIds.size) {
    throw fail('Promotion audience configuration is inconsistent.', 409);
  }

  if (promotion.per_customer_limit != null && !customerProfileId) {
    throw fail('This promotion requires an identified customer.', 409);
  }
  if (!['pending', 'accepted'].includes(initialStatus)) {
    throw fail('Promotion reservation is not supported for this order status.', 400);
  }

  const eligibleItems = promotion.eligibility_scope === 'all_items'
    ? items
    : items.filter((line) => targets.productIds.has(line.itemId)
      || targets.categoryIds.has(line.menuItem.category_id));
  if (!eligibleItems.length) throw fail('No order items qualify for this promotion.', 409);

  const orderSubtotalCents = sumCents(items);
  const eligibleSubtotalCents = sumCents(eligibleItems);
  if (eligibleSubtotalCents <= 0n) throw fail('Eligible items must have a positive subtotal.', 409);
  const configuredValueCents = valueToCents(promotion.discount_value);
  let discountCents;
  if (promotion.discount_type === 'percentage') {
    // discount_value is stored to two decimal places (basis points).
    const numerator = eligibleSubtotalCents * configuredValueCents;
    discountCents = (numerator + 5000n) / 10000n;
  } else if (promotion.discount_type === 'fixed_amount') {
    discountCents = configuredValueCents < eligibleSubtotalCents
      ? configuredValueCents : eligibleSubtotalCents;
  } else {
    throw fail('Promotion discount configuration is invalid.', 409);
  }

  const globalUsage = await repository.countUsage(client, promotion.id);
  if (promotion.max_redemptions != null && globalUsage >= promotion.max_redemptions) {
    throw fail('Promotion redemption limit has been reached.', 409);
  }
  if (promotion.per_customer_limit != null) {
    const customerUsage = await repository.countUsage(client, promotion.id, customerProfileId);
    if (customerUsage >= promotion.per_customer_limit) {
      throw fail('Customer promotion redemption limit has been reached.', 409);
    }
  }

  const finalTotalCents = orderSubtotalCents - discountCents;
  return {
    promotion,
    orderSubtotal: centsToAmount(orderSubtotalCents),
    eligibleSubtotal: centsToAmount(eligibleSubtotalCents),
    discountAmount: centsToAmount(discountCents),
    finalTotal: centsToAmount(finalTotalCents),
    initialState: initialStatus === 'accepted' ? 'redeemed' : 'reserved',
  };
}

async function recordOrderRedemption(client, orderId, customerProfileId, prepared) {
  if (prepared) await repository.insertRedemption(client, orderId, customerProfileId, prepared);
}

async function createPromotion(input) {
  const normalized = normalizePromotion(input);
  try {
    return await repository.createPromotion(normalized);
  } catch (error) {
    if (error.code === '23505') throw fail('A promotion with this promo code already exists.', 409);
    if (error.code === '23503') throw fail('A selected product, category, or customer was not found.', 400);
    throw error;
  }
}

async function updatePromotion(id, input) {
  const normalized = normalizePromotion(input, { preserveActiveWhenOmitted: true });
  try {
    const updated = await repository.updatePromotion(id, normalized);
    if (!updated) throw fail('Promotion not found.', 404);
    return updated;
  } catch (error) {
    if (error.statusCode) throw error;
    if (error.code === '23505') throw fail('A promotion with this promo code already exists.', 409);
    if (error.code === '23503') throw fail('A selected product, category, or customer was not found.', 400);
    throw error;
  }
}

async function setPromotionActive(id, isActive) {
  if (!isActive) {
    const result = await repository.setPromotionActive(id, false);
    if (!result) throw fail('Promotion not found.', 404);
    return result;
  }
  const current = await repository.getPromotion(id);
  if (!current) throw fail('Promotion not found.', 404);
  const candidate = normalizePromotion({
    ...current,
    promoCode: current.promo_code,
    discountType: current.discount_type,
    discountValue: current.discount_value,
    eligibilityScope: current.eligibility_scope,
    audienceType: current.audience_type,
    startsAt: current.starts_at,
    endsAt: current.ends_at,
    timezoneName: current.timezone_name,
    maxRedemptions: current.max_redemptions,
    perCustomerLimit: current.per_customer_limit,
    productIds: current.product_ids,
    categoryIds: current.category_ids,
    customerIds: current.customer_ids,
    isActive,
  });
  try {
    const result = await repository.setPromotionActive(id, candidate.isActive);
    if (!result) throw fail('Promotion not found.', 404);
    return result;
  } catch (error) {
    if (error.statusCode) throw error;
    if (error.code === '23503') throw fail('A selected product, category, or customer was not found.', 400);
    throw error;
  }
}

module.exports = {
  normalizePromotion,
  sumCents,
  valueToCents,
  centsToAmount,
  prepareOrderPromotion,
  recordOrderRedemption,
  listPromotions: repository.listPromotions,
  getPromotion: repository.getPromotion,
  createPromotion,
  updatePromotion,
  setPromotionActive,
};
