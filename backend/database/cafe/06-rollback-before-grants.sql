-- Only before step 04 and before accepting traffic. Retain roles for owner review.
BEGIN;
DO $target$
BEGIN
  IF current_database()<>'fitpod_db' OR current_setting('neon.branch_id',true)
    IS DISTINCT FROM 'br-green-sunset-ao1gag58' THEN
    RAISE EXCEPTION 'Unexpected development target';
  END IF;
END;
$target$;
SET LOCAL lock_timeout='5s';
LOCK TABLE public.cafe_orders,public.payments IN ACCESS EXCLUSIVE MODE;
DO $safe$
BEGIN
 IF EXISTS (SELECT FROM public.cafe_orders WHERE checkout_key IS NOT NULL)
 OR EXISTS (SELECT FROM public.payments WHERE payment_type='CAFE_ORDER' OR cafe_cancelled_at IS NOT NULL)
 OR EXISTS (SELECT FROM pg_proc WHERE oid='public.cafe_wallet_entry(uuid,boolean)'::regprocedure AND prosecdef)
 THEN RAISE EXCEPTION 'Cutover started. Stop for owner recovery'; END IF;
END;
$safe$;
DROP FUNCTION public.cafe_wallet_entry(uuid,boolean);
DROP VIEW public.cafe_order_finance;
DROP VIEW public.cafe_checkout_payments;
DROP INDEX public.cafe_one_settlement;
ALTER TABLE public.payments DROP COLUMN cafe_cancelled_at;
ALTER TABLE public.cafe_orders DROP COLUMN checkout_key, DROP COLUMN checkout_digest;
COMMIT;
