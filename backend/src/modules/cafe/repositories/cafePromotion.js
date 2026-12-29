'use strict';

function unavailable() {
  throw Object.assign(new Error('Promotion unavailable for this cart. Review the code and pickup time.'), {statusCode:409, cafeCode:'PROMOTION_UNAVAILABLE'});
}

// Select the best applicable automatic offer. Explicit offers use cafePromotionService. Never stack.
async function quote(client, customer, lines, subtotal) {
  const offers = () => client.query(`
    WITH cart AS (SELECT * FROM jsonb_to_recordset($2::jsonb)
      AS x(item_id uuid,category_id uuid,amount numeric)),
    offers AS (
      SELECT p.*, sum(x.amount) AS eligible FROM public.cafe_promotions p CROSS JOIN cart x
      WHERE p.is_active AND p.starts_at<=now() AND p.ends_at>now()
        AND p.promo_code IS NULL
        AND (p.audience_type='all_customers' OR EXISTS (SELECT FROM public.cafe_promotion_customers a
          WHERE a.promotion_id=p.id AND a.customer_id=$1))
        AND (p.eligibility_scope='all_items' OR EXISTS (SELECT FROM public.cafe_promotion_products i
          WHERE i.promotion_id=p.id AND i.cafe_item_id=x.item_id)
          OR EXISTS (SELECT FROM public.cafe_promotion_categories c
          WHERE c.promotion_id=p.id AND c.category_id=x.category_id))
      GROUP BY p.id)
    SELECT *, $3::numeric-discount AS final FROM (
      SELECT *,least(eligible,round(CASE WHEN discount_type='percentage'
        THEN eligible*discount_value/100 ELSE discount_value END,2)) AS discount FROM offers
    ) q WHERE discount>0 ORDER BY discount DESC,id LIMIT 1`,
  [customer, JSON.stringify(lines),subtotal]);
  const {rows} = await offers();
  if (!rows.length) {
    return null;
  }
  let offer = rows[0];
  if (Number(offer.final)<=0) unavailable();
  // A fresh statement after the advisory lock sees the previous customer's reservation.
  await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[offer.id]);
  const {rows:[latest]} = await offers();
  if (latest?.id !== offer.id || !(Number(latest.final) > 0)) unavailable();
  offer = latest;
  const {rows:[usage]} = await client.query(`
    SELECT count(*) AS total, count(*) FILTER (WHERE r.customer_id=$2) AS personal
    FROM public.cafe_promotion_redemptions r JOIN public.cafe_orders o ON o.id=r.order_id
    WHERE r.promotion_id=$1 AND (r.redemption_state='redeemed' OR
      (r.redemption_state='reserved' AND o.pickup_at>clock_timestamp()))`,[offer.id,customer]);
  if ((offer.max_redemptions && usage.total>=offer.max_redemptions) ||
      (offer.per_customer_limit && usage.personal>=offer.per_customer_limit)) {
    return null;
  }
  return offer;
}

async function validate(client, id) {
  const {rowCount} = await client.query(`SELECT FROM public.cafe_promotion_redemptions r
    JOIN public.cafe_promotions p ON p.id=r.promotion_id JOIN public.cafe_orders o ON o.id=r.order_id
    WHERE r.order_id=$1 AND (r.redemption_state<>'reserved' OR NOT p.is_active OR
      p.starts_at>now() OR p.ends_at<=now() OR o.total_amount<>r.final_total)`,[id]);
  if (rowCount) unavailable();
}

async function finish(client,id,redeem) {
  await client.query(`UPDATE public.cafe_promotion_redemptions SET
    redemption_state=CASE WHEN $2 THEN 'redeemed' ELSE 'released' END,
    redeemed_at=CASE WHEN $2 THEN clock_timestamp() ELSE redeemed_at END,
    released_at=CASE WHEN NOT $2 THEN clock_timestamp() END, updated_at=now()
    WHERE order_id=$1 AND redemption_state<>'released'`,[id,redeem]);
}
module.exports = {quote,validate,finish};
