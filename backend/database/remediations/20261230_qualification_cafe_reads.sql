-- Reviewed qualification only. Apply using a branch-scoped administrative connection.
BEGIN;
SET LOCAL lock_timeout = '3s';
DO $guard$
BEGIN
  IF current_database() <> 'fitpod_db'
     OR current_setting('neon.branch_id', true) IS DISTINCT FROM 'br-late-frost-aowmpi1h' THEN
    RAISE EXCEPTION 'Wrong qualification database or branch';
  END IF;
  IF EXISTS (
    SELECT FROM unnest(ARRAY['public.cafe_promotions',
      'public.cafe_promotion_products',
      'public.cafe_promotion_categories',
      'public.cafe_promotion_customers',
      'public.cafe_promotion_redemptions']::regclass[]) AS target(relation)
    WHERE has_any_column_privilege('fitpod_shared_runtime', relation, 'SELECT,INSERT,UPDATE,REFERENCES')
       OR has_table_privilege('fitpod_shared_runtime', relation, 'DELETE,TRUNCATE,TRIGGER,MAINTAIN')
  ) THEN
    RAISE EXCEPTION 'Privilege baseline changed; review before granting';
  END IF;
END
$guard$;

GRANT SELECT (id, name, description, promo_code, discount_type, discount_value,
  eligibility_scope, audience_type, starts_at, ends_at, timezone_name,
  max_redemptions, per_customer_limit, is_active, created_at, updated_at)
  ON TABLE public.cafe_promotions TO fitpod_shared_runtime;

GRANT SELECT (promotion_id, cafe_item_id)
  ON TABLE public.cafe_promotion_products TO fitpod_shared_runtime;

GRANT SELECT (promotion_id, category_id)
  ON TABLE public.cafe_promotion_categories TO fitpod_shared_runtime;

GRANT SELECT (promotion_id, customer_id)
  ON TABLE public.cafe_promotion_customers TO fitpod_shared_runtime;

GRANT SELECT (order_id, promotion_id, customer_id, promotion_name_snapshot, promo_code_snapshot,
  discount_type_snapshot, discount_value_snapshot, order_subtotal_amount,
  eligible_subtotal_amount, discount_amount, final_total, redemption_state,
  created_at, redeemed_at, released_at)
  ON TABLE public.cafe_promotion_redemptions TO fitpod_shared_runtime;

COMMIT;
