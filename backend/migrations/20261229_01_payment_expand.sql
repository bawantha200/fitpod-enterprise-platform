BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';
SET LOCAL search_path = pg_catalog, public;
-- Additive. The original fields and all existing writers remain operational.
DO $guard$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_class WHERE oid='public.cafe_checkout_payments'::regclass
        AND relkind='v' AND reloptions @> ARRAY['security_barrier=true','check_option=cascaded'])
    OR NOT EXISTS (SELECT FROM pg_class WHERE oid='public.cafe_order_finance'::regclass AND relkind='v')
    OR NOT EXISTS (SELECT FROM pg_index WHERE indexrelid='public.payments_customer_topup_request'::regclass
        AND indrelid='public.payments'::regclass AND indisvalid AND indisunique
        AND pg_get_indexdef(indexrelid) LIKE '%(customer_id, topup_request_key) WHERE (topup_request_key IS NOT NULL)')
    OR NOT EXISTS (SELECT FROM pg_index WHERE indexrelid='public.cafe_one_settlement'::regclass AND indisvalid AND indisunique)
    OR (SELECT count(*) FROM pg_attribute WHERE attrelid='public.payments'::regclass AND NOT attisdropped
      AND ((attname IN ('topup_cancelled_at','cafe_cancelled_at') AND atttypid='timestamptz'::regtype)
        OR (attname='topup_request_key' AND atttypid='uuid'::regtype)))<>3
    OR EXISTS (SELECT FROM pg_attribute WHERE attrelid='public.payments'::regclass AND attname IN ('cancelled_at','request_key'))
    OR has_any_column_privilege('fitpod_cafe_runtime','public.payments','INSERT,UPDATE')
    OR NOT has_column_privilege('fitpod_booking_v4','public.payments','topup_request_key','INSERT')
    OR NOT has_column_privilege('fitpod_cafe_runtime','public.cafe_checkout_payments','cafe_cancelled_at','UPDATE')
    THEN RAISE EXCEPTION 'Review payment baseline and role grants'; END IF;
END;
$guard$;

-- Caller verifies the signed notification, merchant, currency and amount first.
-- This operation cannot settle, credit, reopen or affect another module.
CREATE FUNCTION public.finish_unsuccessful_topup(merchant_ref text, cancelled boolean)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $body$
BEGIN
  IF cancelled IS NULL OR merchant_ref IS NULL THEN RAISE EXCEPTION 'Missing payment outcome'; END IF;
  UPDATE public.payments
     SET status='FAILED', topup_cancelled_at=CASE WHEN cancelled THEN clock_timestamp() END
   WHERE merchant_order_id=merchant_ref AND payment_type='TOPUP'
     AND payment_gateway='PAYHERE' AND status='PENDING';
  -- A repeated notification is a no-op. Reject ambiguous references.
  IF (SELECT count(*) FROM public.payments WHERE merchant_order_id=merchant_ref) > 1 THEN
    RAISE EXCEPTION 'Ambiguous merchant reference';
  END IF;
END;
$body$;
REVOKE ALL ON FUNCTION public.finish_unsuccessful_topup(text,boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.finish_unsuccessful_topup(text,boolean) TO fitpod_booking_v4;
COMMIT;
