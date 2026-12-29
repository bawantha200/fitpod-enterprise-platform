const pool = require('../../../shared/db/db');

async function transaction(work) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query("SET LOCAL lock_timeout = '3s'");
    await client.query("SET LOCAL statement_timeout = '30s'");
    const result = await work(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

const selectWithTargets = `
  SELECT p.*,
         COALESCE((SELECT array_agg(pp.cafe_item_id ORDER BY pp.cafe_item_id)
                     FROM public.cafe_promotion_products pp
                    WHERE pp.promotion_id = p.id), ARRAY[]::uuid[]) AS product_ids,
         COALESCE((SELECT array_agg(pc.category_id ORDER BY pc.category_id)
                     FROM public.cafe_promotion_categories pc
                    WHERE pc.promotion_id = p.id), ARRAY[]::uuid[]) AS category_ids,
         COALESCE((SELECT array_agg(pcu.customer_id ORDER BY pcu.customer_id)
                     FROM public.cafe_promotion_customers pcu
                    WHERE pcu.promotion_id = p.id), ARRAY[]::uuid[]) AS customer_ids
    FROM public.cafe_promotions p`;

async function getPromotion(id, queryable = pool) {
  const result = await queryable.query(`${selectWithTargets} WHERE p.id = $1`, [id]);
  return result.rows[0] || null;
}

async function listPromotions(queryable = pool) {
  const result = await queryable.query(`${selectWithTargets} ORDER BY p.created_at DESC, p.id`);
  return result.rows;
}

async function insertTargets(client, promotionId, { productIds, categoryIds, customerIds }) {
  for (const [table, column, ids] of [
    ['cafe_promotion_products', 'cafe_item_id', productIds],
    ['cafe_promotion_categories', 'category_id', categoryIds],
    ['cafe_promotion_customers', 'customer_id', customerIds],
  ]) {
    if (ids.length) await client.query(
      `INSERT INTO public.${table} (promotion_id, ${column})
       SELECT $1, target.id FROM unnest($2::uuid[]) AS target(id)`,
      [promotionId, ids],
    );
  }
}

async function createPromotion(input) {
  return transaction(async (client) => {
    const result = await client.query(
      `INSERT INTO public.cafe_promotions
         (name, description, promo_code, discount_type, discount_value,
          eligibility_scope, audience_type, starts_at, ends_at, timezone_name,
          max_redemptions, per_customer_limit, is_active)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
       RETURNING id`,
      [input.name, input.description, input.promoCode, input.discountType,
        input.discountValue, input.eligibilityScope, input.audienceType,
        input.startsAt, input.endsAt, input.timezoneName,
        input.maxRedemptions, input.perCustomerLimit, input.isActive],
    );
    const promotionId = result.rows[0].id;
    await insertTargets(client, promotionId, input);
    return getPromotion(promotionId, client);
  });
}

async function updatePromotion(id, input) {
  return transaction(async (client) => {
    const current = await client.query(
      'SELECT id FROM public.cafe_promotions WHERE id = $1 FOR UPDATE', [id],
    );
    if (!current.rowCount) return null;
    await serializePromotion(client, id);

    await client.query(
      `UPDATE public.cafe_promotions
          SET name = $2, description = $3, promo_code = $4,
              discount_type = $5, discount_value = $6,
              eligibility_scope = $7, audience_type = $8,
              starts_at = $9, ends_at = $10, timezone_name = $11,
              max_redemptions = $12, per_customer_limit = $13,
              is_active = COALESCE($14, is_active), updated_at = now()
        WHERE id = $1`,
      [id, input.name, input.description, input.promoCode, input.discountType,
        input.discountValue, input.eligibilityScope, input.audienceType,
        input.startsAt, input.endsAt, input.timezoneName,
        input.maxRedemptions, input.perCustomerLimit, input.isActive],
    );

    await client.query('DELETE FROM public.cafe_promotion_products WHERE promotion_id = $1', [id]);
    await client.query('DELETE FROM public.cafe_promotion_categories WHERE promotion_id = $1', [id]);
    await client.query('DELETE FROM public.cafe_promotion_customers WHERE promotion_id = $1', [id]);
    await insertTargets(client, id, input);
    return getPromotion(id, client);
  });
}

async function setPromotionActive(id, isActive) {
  return transaction(async (client) => {
    const locked = await client.query(
      'SELECT * FROM public.cafe_promotions WHERE id = $1 FOR UPDATE', [id],
    );
    if (!locked.rowCount) return null;
    await serializePromotion(client, id);
    if (isActive) {
      const [products, categories, customers, timezone] = await Promise.all([
        client.query('SELECT count(*)::integer AS count FROM public.cafe_promotion_products WHERE promotion_id = $1', [id]),
        client.query('SELECT count(*)::integer AS count FROM public.cafe_promotion_categories WHERE promotion_id = $1', [id]),
        client.query('SELECT count(*)::integer AS count FROM public.cafe_promotion_customers WHERE promotion_id = $1', [id]),
        client.query('SELECT EXISTS (SELECT 1 FROM pg_timezone_names WHERE name = $1) AS valid', [locked.rows[0].timezone_name]),
      ]);
      const productCount = products.rows[0].count;
      const categoryCount = categories.rows[0].count;
      const customerCount = customers.rows[0].count;
      const row = locked.rows[0];
      if ((row.eligibility_scope === 'all_items' && (productCount || categoryCount))
          || (row.eligibility_scope === 'selected_targets' && !productCount && !categoryCount)
          || (row.eligibility_scope !== 'all_items' && row.eligibility_scope !== 'selected_targets')
          || (row.audience_type === 'all_customers' && customerCount)
          || (row.audience_type === 'selected_customers' && !customerCount)
          || (row.audience_type !== 'all_customers' && row.audience_type !== 'selected_customers')
          || !timezone.rows[0].valid) {
        const error = new Error('Promotion configuration is not valid for activation.');
        error.statusCode = 400;
        throw error;
      }
    }
    await client.query(
      'UPDATE public.cafe_promotions SET is_active = $2, updated_at = now() WHERE id = $1',
      [id, isActive],
    );
    return getPromotion(id, client);
  });
}

// Restricted checkouts cannot take row locks on the promotion catalog. Coordinate
// reservations with the existing edit and activation transactions by canonical ID.
async function serializePromotion(client, id) {
  await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1::uuid::text,0))', [id]);
}

async function lockPromotionForOrder(client, { promotionId, promoCode }, restricted = false) {
  if (restricted) {
    const id = promotionId || (await client.query(
      'SELECT id FROM public.cafe_promotions WHERE lower(btrim(promo_code)) = lower(btrim($1))', [promoCode],
    )).rows[0]?.id;
    if (!id) return null;
    await serializePromotion(client, id);
    // A new statement after waiting sees the latest committed edits and usage.
    const { rows } = await client.query(
      `SELECT p.*, clock_timestamp() AS database_now FROM public.cafe_promotions p
        WHERE p.id = $1 AND ($2::text IS NULL OR lower(btrim(p.promo_code)) = lower(btrim($2)))`,
      [id, promoCode || null],
    );
    return rows[0] || null;
  }
  const result = promotionId
    ? await client.query(
      'SELECT p.*, now() AS database_now FROM public.cafe_promotions p WHERE p.id = $1 FOR UPDATE', [promotionId],
    )
    : await client.query(
      `SELECT p.*, now() AS database_now FROM public.cafe_promotions p
        WHERE p.promo_code IS NOT NULL
          AND lower(btrim(p.promo_code)) = lower(btrim($1))
        FOR UPDATE`, [promoCode],
    );
  return result.rows[0] || null;
}

async function getTargetsForOrder(client, promotionId) {
  const [products, categories, customers] = await Promise.all([
    client.query('SELECT cafe_item_id FROM public.cafe_promotion_products WHERE promotion_id = $1', [promotionId]),
    client.query('SELECT category_id FROM public.cafe_promotion_categories WHERE promotion_id = $1', [promotionId]),
    client.query('SELECT customer_id FROM public.cafe_promotion_customers WHERE promotion_id = $1', [promotionId]),
  ]);
  return {
    productIds: new Set(products.rows.map((row) => row.cafe_item_id)),
    categoryIds: new Set(categories.rows.map((row) => row.category_id)),
    customerIds: new Set(customers.rows.map((row) => row.customer_id)),
  };
}

async function countUsage(client, promotionId, customerId = null) {
  const result = customerId
    ? await client.query(
      `SELECT count(*)::integer AS count
         FROM public.cafe_promotion_redemptions
        WHERE promotion_id = $1 AND customer_id = $2
          AND redemption_state IN ('reserved', 'redeemed')`,
      [promotionId, customerId],
    )
    : await client.query(
      `SELECT count(*)::integer AS count
         FROM public.cafe_promotion_redemptions
        WHERE promotion_id = $1
          AND redemption_state IN ('reserved', 'redeemed')`,
      [promotionId],
    );
  return result.rows[0]?.count ?? 0;
}

async function insertRedemption(client, orderId, customerId, prepared) {
  await client.query(
    `INSERT INTO public.cafe_promotion_redemptions
       (promotion_id, order_id, customer_id,
        promotion_name_snapshot, promo_code_snapshot,
        discount_type_snapshot, discount_value_snapshot,
        order_subtotal_amount, eligible_subtotal_amount,
        discount_amount, final_total, redemption_state,
        redeemed_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12,
             CASE WHEN $12 = 'redeemed' THEN now() ELSE NULL END)`,
    [prepared.promotion.id, orderId, customerId,
      prepared.promotion.name, prepared.promotion.promo_code,
      prepared.promotion.discount_type, prepared.promotion.discount_value,
      prepared.orderSubtotal, prepared.eligibleSubtotal,
      prepared.discountAmount, prepared.finalTotal, prepared.initialState],
  );
}

async function applyRedemptionStatus(client, orderId, status) {
  if (status === 'accepted') {
    await client.query(
      `UPDATE public.cafe_promotion_redemptions
          SET redemption_state = 'redeemed',
              redeemed_at = COALESCE(redeemed_at, now())
        WHERE order_id = $1 AND redemption_state = 'reserved'`,
      [orderId],
    );
  } else if (status === 'rejected' || status === 'cancelled') {
    await client.query(
      `UPDATE public.cafe_promotion_redemptions
          SET redemption_state = 'released',
              released_at = COALESCE(released_at, now())
        WHERE order_id = $1 AND redemption_state IN ('reserved', 'redeemed')`,
      [orderId],
    );
  }
}

async function findRedemptionByOrder(orderId, queryable = pool) {
  const result = await queryable.query(
    `SELECT id, order_id, promotion_id, customer_id, redemption_state,
            redeemed_at, released_at
       FROM public.cafe_promotion_redemptions
      WHERE order_id = $1`, [orderId],
  );
  return result.rows[0] || null;
}

module.exports = {
  transaction,
  getPromotion,
  listPromotions,
  createPromotion,
  updatePromotion,
  setPromotionActive,
  lockPromotionForOrder,
  getTargetsForOrder,
  countUsage,
  insertRedemption,
  applyRedemptionStatus,
  findRedemptionByOrder,
};
