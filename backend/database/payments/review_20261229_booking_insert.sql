-- Optional owner-reviewed hardening after expansion and before cutover.
-- The request-key grant follows the column rename in both directions.
BEGIN;
SET LOCAL search_path=pg_catalog,public;
SET LOCAL lock_timeout='5s';
DO $guard$
BEGIN
  IF NOT has_function_privilege('fitpod_booking_v4','public.finish_unsuccessful_topup(text,boolean)','EXECUTE')
    OR NOT has_table_privilege('fitpod_booking_v4','public.payments','INSERT')
    OR EXISTS (SELECT FROM pg_attribute WHERE attrelid='public.payments'::regclass
       AND attnum>0 AND NOT attisdropped AND attname NOT IN
       ('id','customer_id','booking_id','cafe_order_id','payment_type','amount','payment_gateway',
        'merchant_order_id','gateway_transaction_id','status','created_at','paid_at',
        'topup_request_key','topup_cancelled_at','cafe_cancelled_at'))
  THEN RAISE EXCEPTION 'Review Booking INSERT baseline'; END IF;
END;
$guard$;

REVOKE INSERT ON public.payments FROM fitpod_booking_v4;
REVOKE INSERT (id,cafe_order_id,gateway_transaction_id,created_at,cafe_cancelled_at,topup_cancelled_at)
  ON public.payments FROM fitpod_booking_v4;
GRANT INSERT (customer_id,booking_id,payment_type,amount,payment_gateway,
              merchant_order_id,status,paid_at,topup_request_key)
  ON public.payments TO fitpod_booking_v4;

DO $verify$
BEGIN
  IF EXISTS (SELECT FROM pg_attribute a WHERE a.attrelid='public.payments'::regclass
     AND a.attnum>0 AND NOT a.attisdropped AND
     has_column_privilege('fitpod_booking_v4',a.attrelid,a.attnum,'INSERT')
       IS DISTINCT FROM (a.attname IN ('customer_id','booking_id','payment_type','amount',
         'payment_gateway','merchant_order_id','status','paid_at','topup_request_key')))
  THEN RAISE EXCEPTION 'Unexpected effective payment INSERT permissions'; END IF;
END;
$verify$;
COMMIT;
