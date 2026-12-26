const assert = require('node:assert/strict');
const { test } = require('node:test');
const promotionRepository = require('../src/modules/cafe/repositories/cafePromotionRepository');
const promotionService = require('../src/modules/cafe/services/cafePromotionService');

const PROMOTION_ID = 'b13b0000-0000-4000-8000-000000000001';
const CUSTOMER_ID = 'b13b0000-0000-4000-8000-000000000002';
const ITEM_A = 'b13b0000-0000-4000-8000-000000000003';
const ITEM_B = 'b13b0000-0000-4000-8000-000000000004';
const CATEGORY_A = 'b13b0000-0000-4000-8000-000000000005';
const CATEGORY_B = 'b13b0000-0000-4000-8000-000000000006';

const original = Object.fromEntries([
  'lockPromotionForOrder', 'getTargetsForOrder', 'countUsage',
].map((key) => [key, promotionRepository[key]]));

test('promotion configuration, authoritative discounts, eligibility, audience and limits', async () => {
  const promotion = {
    id: PROMOTION_ID,
    name: 'Lunch offer',
    promo_code: 'LUNCH10',
    discount_type: 'percentage',
    discount_value: '10.00',
    eligibility_scope: 'selected_targets',
    audience_type: 'selected_customers',
    starts_at: '2026-12-01T00:00:00.000Z',
    ends_at: '2027-01-01T00:00:00.000Z',
    timezone_name: 'Asia/Colombo',
    is_active: true,
    max_redemptions: 4,
    per_customer_limit: 2,
    database_now: '2026-12-25T00:00:00.000Z',
  };
  let targets = {
    productIds: new Set([ITEM_A]),
    categoryIds: new Set([CATEGORY_B]),
    customerIds: new Set([CUSTOMER_ID]),
  };
  let usage = 0;
  let customerUsage = 0;

  promotionRepository.lockPromotionForOrder = async (_client, query) => {
    if (query.promoCode) assert.equal(query.promoCode, 'LUNCH10');
    return { ...promotion };
  };
  promotionRepository.getTargetsForOrder = async () => targets;
  promotionRepository.countUsage = async (_client, _id, customerId) => {
    assert.ok(customerId === undefined || customerId === CUSTOMER_ID);
    return customerId ? customerUsage : usage;
  };

  try {
    await assert.rejects(promotionService.prepareOrderPromotion({}, {
      promotionId: PROMOTION_ID, promoCode: 'LUNCH10', customerProfileId: CUSTOMER_ID,
      items: [], initialStatus: 'pending',
    }), /either promotionId or promoCode/);
    const items = [
      { itemId: ITEM_A, quantity: 2, menuItem: { selling_price: '100.00', category_id: CATEGORY_A } },
      { itemId: ITEM_B, quantity: 1, menuItem: { selling_price: '50.00', category_id: CATEGORY_B } },
      { itemId: 'b13b0000-0000-4000-8000-000000000007', quantity: 1,
        menuItem: { selling_price: '70.00', category_id: CATEGORY_A } },
    ];
    const calculated = await promotionService.prepareOrderPromotion({}, {
      promoCode: 'LUNCH10', customerProfileId: CUSTOMER_ID, items, initialStatus: 'pending',
    });
    assert.equal(calculated.orderSubtotal, '320.00');
    assert.equal(calculated.eligibleSubtotal, '250.00');
    assert.equal(calculated.discountAmount, '25.00');
    assert.equal(calculated.finalTotal, '295.00');
    assert.equal(calculated.initialState, 'reserved');

    promotion.discount_type = 'fixed_amount';
    promotion.discount_value = '400.00';
    const fixed = await promotionService.prepareOrderPromotion({}, {
      promotionId: PROMOTION_ID, customerProfileId: CUSTOMER_ID, items, initialStatus: 'pending',
    });
    assert.equal(fixed.discountAmount, '250.00');
    assert.equal(fixed.finalTotal, '70.00');

    promotion.discount_type = 'percentage';
    promotion.discount_value = '100.00';
    const accepted = await promotionService.prepareOrderPromotion({}, {
      promotionId: PROMOTION_ID, customerProfileId: CUSTOMER_ID, items, initialStatus: 'accepted',
    });
    assert.equal(accepted.discountAmount, '250.00');
    assert.equal(accepted.initialState, 'redeemed');

    promotion.starts_at = '2026-12-25T00:00:00.001Z';
    await assert.rejects(promotionService.prepareOrderPromotion({}, {
      promotionId: PROMOTION_ID, customerProfileId: CUSTOMER_ID, items, initialStatus: 'pending',
    }), (error) => error.statusCode === 409 && /time window/.test(error.message));
    promotion.starts_at = '2026-12-01T00:00:00.000Z';
    promotion.ends_at = '2026-12-25T00:00:00.000Z';
    await assert.rejects(promotionService.prepareOrderPromotion({}, {
      promotionId: PROMOTION_ID, customerProfileId: CUSTOMER_ID, items, initialStatus: 'pending',
    }), (error) => error.statusCode === 409 && /time window/.test(error.message));
    promotion.ends_at = '2027-01-01T00:00:00.000Z';

    usage = 4;
    await assert.rejects(
      promotionService.prepareOrderPromotion({}, {
        promotionId: PROMOTION_ID, customerProfileId: CUSTOMER_ID, items, initialStatus: 'pending',
      }),
      (error) => error.statusCode === 409 && /limit/.test(error.message),
    );
    usage = 0;
    customerUsage = 2;
    await assert.rejects(
      promotionService.prepareOrderPromotion({}, {
        promoCode: 'LUNCH10', customerProfileId: CUSTOMER_ID, items, initialStatus: 'pending',
      }),
      (error) => error.statusCode === 409 && /Customer promotion redemption limit/.test(error.message),
    );
    customerUsage = 0;
    targets.customerIds = new Set();
    promotion.audience_type = 'selected_customers';
    await assert.rejects(
      promotionService.prepareOrderPromotion({}, {
        promoCode: 'LUNCH10', customerProfileId: CUSTOMER_ID, items, initialStatus: 'pending',
      }),
      (error) => error.statusCode === 409 && /not available for this customer/.test(error.message),
    );
    targets.customerIds = new Set([CUSTOMER_ID]);
    promotion.per_customer_limit = null;
    promotion.audience_type = 'all_customers';
    promotion.customer_ids = [];
    targets = { productIds: new Set([ITEM_A]), categoryIds: new Set([CATEGORY_B]), customerIds: new Set() };
    const anonymous = await promotionService.prepareOrderPromotion({}, {
      promoCode: 'LUNCH10', customerProfileId: null, items, initialStatus: 'accepted',
    });
    assert.equal(anonymous.initialState, 'redeemed');
    promotion.per_customer_limit = 1;
    await assert.rejects(
      promotionService.prepareOrderPromotion({}, {
        promoCode: 'LUNCH10', customerProfileId: null, items, initialStatus: 'accepted',
      }),
      (error) => error.statusCode === 409 && /identified customer/.test(error.message),
    );

    assert.throws(() => promotionService.normalizePromotion({
      name: 'Invalid', discountType: 'percentage', discountValue: 101,
      eligibilityScope: 'selected_targets', audienceType: 'all_customers',
      startsAt: '2026-12-01T00:00:00Z', endsAt: '2027-01-01T00:00:00Z',
      timezoneName: 'Asia/Colombo', productIds: [], categoryIds: [], customerIds: [],
    }), /discountValue/);
    assert.throws(() => promotionService.normalizePromotion({
      name: 'Empty target', discountType: 'fixed_amount', discountValue: 10,
      eligibilityScope: 'selected_targets', audienceType: 'all_customers',
      startsAt: '2026-12-01T00:00:00Z', endsAt: '2027-01-01T00:00:00Z',
      timezoneName: 'Asia/Colombo', productIds: [], categoryIds: [], customerIds: [],
    }), /at least one product or category/);
    assert.throws(() => promotionService.normalizePromotion({
      name: 'All with targets', discountType: 'fixed_amount', discountValue: 10,
      eligibilityScope: 'all_items', audienceType: 'all_customers',
      startsAt: '2026-12-01T00:00:00Z', endsAt: '2027-01-01T00:00:00Z',
      timezoneName: 'Asia/Colombo', productIds: [ITEM_A], categoryIds: [], customerIds: [],
    }), /cannot include/);
  } finally {
    for (const [key, value] of Object.entries(original)) promotionRepository[key] = value;
  }
});

test('money helpers round aggregate subtotals and percentage discounts to cents', () => {
  assert.equal(promotionService.sumCents([
    { quantity: 1, menuItem: { selling_price: '1.005' } },
    { quantity: 1, menuItem: { selling_price: '1.005' } },
  ]), 201n);
  assert.equal(promotionService.centsToAmount(201n), '2.01');
  assert.equal(promotionService.valueToCents('10.00'), 1000n);
});

test('promotion updates preserve activation when omitted and honor an explicit deactivation', async () => {
  const originalUpdate = promotionRepository.updatePromotion;
  promotionRepository.updatePromotion = async (_id, input) => input;
  const input = {
    name: 'Keep active', discountType: 'fixed_amount', discountValue: '10.00',
    eligibilityScope: 'all_items', audienceType: 'all_customers',
    startsAt: '2026-12-01T00:00:00Z', endsAt: '2027-01-01T00:00:00Z',
    timezoneName: 'Asia/Colombo',
  };
  try {
    assert.equal((await promotionService.updatePromotion(PROMOTION_ID, input)).isActive, null);
    assert.equal((await promotionService.updatePromotion(PROMOTION_ID, { ...input, isActive: false })).isActive, false);
  } finally {
    promotionRepository.updatePromotion = originalUpdate;
  }
});

test('all-items and selected-target applicability use product OR category matching', async () => {
  const items = [
    { itemId: ITEM_A, quantity: 1, menuItem: { selling_price: '20.00', category_id: CATEGORY_A } },
    { itemId: ITEM_B, quantity: 1, menuItem: { selling_price: '30.00', category_id: CATEGORY_B } },
  ];
  promotionRepository.lockPromotionForOrder = async () => ({
    id: PROMOTION_ID, name: 'Targeted', promo_code: null, discount_type: 'fixed_amount',
    discount_value: '10.00', eligibility_scope: 'selected_targets', audience_type: 'all_customers',
    starts_at: '2026-12-01T00:00:00Z', ends_at: '2027-01-01T00:00:00Z',
    database_now: '2026-12-25T00:00:00Z', is_active: true,
    max_redemptions: null, per_customer_limit: null,
  });
  promotionRepository.getTargetsForOrder = async () => ({
    productIds: new Set([ITEM_A]), categoryIds: new Set([CATEGORY_B]), customerIds: new Set(),
  });
  promotionRepository.countUsage = async () => 0;
  try {
    const result = await promotionService.prepareOrderPromotion({}, {
      promotionId: PROMOTION_ID, items, customerProfileId: null, initialStatus: 'accepted',
    });
    assert.equal(result.orderSubtotal, '50.00');
    assert.equal(result.eligibleSubtotal, '50.00');

    promotionRepository.getTargetsForOrder = async () => ({
      productIds: new Set(), categoryIds: new Set(), customerIds: new Set(),
    });
    await assert.rejects(
      promotionService.prepareOrderPromotion({}, {
        promotionId: PROMOTION_ID, items, customerProfileId: null, initialStatus: 'accepted',
      }),
      (error) => error.statusCode === 409 && /no selected/.test(error.message),
    );
  } finally {
    for (const [key, value] of Object.entries(original)) promotionRepository[key] = value;
  }
});
