BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';
SET LOCAL search_path = pg_catalog, public;
-- Optional, offline only. Return to the expanded schema, preserving new attempts.
LOCK TABLE public.payments IN ACCESS EXCLUSIVE MODE;
-- Capture exact identities before renaming any columns. A missing or
-- inaccessible retirement rule is a hard stop on this deployment target.
CREATE TEMP TABLE retirement_before ON COMMIT DROP AS
 SELECT id FROM public.m026_retired_ids() AS retired(id);
ALTER TABLE public.payments ADD COLUMN topup_cancelled_at timestamptz;
UPDATE public.payments SET topup_cancelled_at=cancelled_at, cancelled_at=NULL
 WHERE payment_type='TOPUP' AND cancelled_at IS NOT NULL;
ALTER TABLE public.payments DROP CONSTRAINT payments_request_scope,
 DROP CONSTRAINT payments_cancelled_failure,
 ADD CONSTRAINT cafe_cancelled_failure CHECK(cancelled_at IS NULL OR
     (payment_type='CAFE_ORDER' AND status='FAILED'));
ALTER TABLE public.payments RENAME COLUMN cancelled_at TO cafe_cancelled_at;
ALTER TABLE public.payments RENAME COLUMN request_key TO topup_request_key;
ALTER INDEX public.payments_customer_request RENAME TO payments_customer_topup_request;
-- Caller verifies the signed notification, merchant, currency and amount first.
-- This operation cannot settle, credit, reopen or affect another module.
CREATE OR REPLACE FUNCTION public.finish_unsuccessful_topup(merchant_ref text, cancelled boolean)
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
-- Match only the reviewed predicate. Preserve the fingerprint projection,
-- allowlist, branch, activation gate, grants and function settings verbatim.
DO $booking$
DECLARE
  fn oid := 'public.m026_retired_ids()'::regprocedure;
  original text;
  prior constant text := replace($predicate$p.cancelled_at IS NOT NULL
                  OR p.cafe_order_id IS NOT NULL
                  OR p.request_key IS NOT NULL$predicate$, E'\r\n', E'\n');
  replacement constant text := replace($predicate$p.cafe_cancelled_at IS NOT NULL
                  OR p.cafe_order_id IS NOT NULL
                  OR p.topup_request_key IS NOT NULL
                  OR p.topup_cancelled_at IS NOT NULL$predicate$, E'\r\n', E'\n');
BEGIN
  IF EXISTS (SELECT FROM pg_proc WHERE pronamespace='public'::regnamespace
      AND oid NOT IN (fn,'public.finish_unsuccessful_topup(text,boolean)'::regprocedure)
      AND prosrc ~ '\mp[.](request_key|cancelled_at)') THEN
    RAISE EXCEPTION 'Unreviewed payment field dependency in a routine';
  END IF;
  SELECT pg_get_functiondef(p.oid) INTO original FROM pg_proc p
    WHERE p.oid=fn AND p.proowner=current_user::regrole
      AND p.proowner=(SELECT relowner FROM pg_class WHERE oid='public.bookings'::regclass)
      AND p.prosecdef AND p.proretset AND p.prorettype='uuid'::regtype
      AND p.provolatile='s' AND p.prolang=(SELECT oid FROM pg_language WHERE lanname='sql');
  IF original IS NULL OR position(prior in original)=0
    OR regexp_count(original,'p[.](request_key|cancelled_at)')<>2
    OR original ~ '(cafe_cancelled_at|topup_request_key|topup_cancelled_at)' THEN
    RAISE EXCEPTION 'Booking owner review required for m026_retired_ids';
  END IF;
  EXECUTE replace(original,prior,replacement);
  IF pg_get_functiondef(fn) IS DISTINCT FROM replace(original,prior,replacement)
    OR (SELECT array_agg(id ORDER BY id) FROM pg_temp.retirement_before)
       IS DISTINCT FROM (SELECT array_agg(id ORDER BY id) FROM public.m026_retired_ids() AS retired(id))
  THEN RAISE EXCEPTION 'Booking retirement definition or cohort changed'; END IF;
END;
$booking$;
DO $verify$
BEGIN
  PERFORM payment_status FROM public.cafe_order_finance LIMIT 1;
  IF NOT has_column_privilege('fitpod_shared_runtime','public.payments','topup_cancelled_at','SELECT')
    OR NOT has_column_privilege('fitpod_booking_v4','public.payments','topup_cancelled_at','SELECT')
    THEN RAISE EXCEPTION 'Review restored read privileges'; END IF;
END;
$verify$;
COMMIT;
