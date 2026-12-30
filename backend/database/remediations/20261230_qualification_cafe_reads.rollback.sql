-- Restore the recorded pre-change ACL on the approved qualification branch.
BEGIN;
SET LOCAL lock_timeout = '3s';
DO $guard$
BEGIN
  IF current_database() <> 'fitpod_db'
     OR current_setting('neon.branch_id', true) IS DISTINCT FROM 'br-late-frost-aowmpi1h' THEN
    RAISE EXCEPTION 'Wrong qualification database or branch';
  END IF;
END
$guard$;

REVOKE SELECT (id, name, description, promo_code, discount_type, discount_value,
  eligibility_scope, audience_type, starts_at, ends_at, timezone_name,
  max_redemptions, per_customer_limit, is_active, created_at, updated_at)
  ON TABLE public.cafe_promotions FROM fitpod_shared_runtime;

REVOKE SELECT (promotion_id, cafe_item_id)
  ON TABLE public.cafe_promotion_products FROM fitpod_shared_runtime;

REVOKE SELECT (promotion_id, category_id)
  ON TABLE public.cafe_promotion_categories FROM fitpod_shared_runtime;

REVOKE SELECT (promotion_id, customer_id)
  ON TABLE public.cafe_promotion_customers FROM fitpod_shared_runtime;

REVOKE SELECT (order_id, promotion_id, customer_id, promotion_name_snapshot, promo_code_snapshot,
  discount_type_snapshot, discount_value_snapshot, order_subtotal_amount,
  eligible_subtotal_amount, discount_amount, final_total, redemption_state,
  created_at, redeemed_at, released_at)
  ON TABLE public.cafe_promotion_redemptions FROM fitpod_shared_runtime;

COMMIT;
