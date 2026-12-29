BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';
SET LOCAL search_path = pg_catalog, public;
-- Offline cutover only, after all old API workers and jobs are drained.
LOCK TABLE public.payments IN ACCESS EXCLUSIVE MODE;
-- Capture exact identities before renaming any columns. A missing or
-- inaccessible retirement rule is a hard stop on this deployment target.
CREATE TEMP TABLE retirement_before ON COMMIT DROP AS
 SELECT id FROM public.m026_retired_ids() AS retired(id);
DO $check$
BEGIN
  IF NOT has_function_privilege('fitpod_booking_v4','public.finish_unsuccessful_topup(text,boolean)','EXECUTE')
     OR NOT EXISTS (SELECT FROM pg_index WHERE indexrelid='public.payments_customer_topup_request'::regclass
       AND indisvalid AND indisunique AND indrelid='public.payments'::regclass)
     OR EXISTS (SELECT FROM pg_depend d JOIN pg_attribute a
       ON a.attrelid=d.refobjid AND a.attnum=d.refobjsubid
       WHERE d.refclassid='pg_class'::regclass AND a.attrelid='public.payments'::regclass
         AND a.attname='topup_cancelled_at')
     OR EXISTS (SELECT FROM public.payments WHERE
       (topup_request_key IS NOT NULL AND payment_type<>'TOPUP')
       OR (topup_cancelled_at IS NOT NULL AND payment_type<>'TOPUP')
       OR (cafe_cancelled_at IS NOT NULL AND payment_type<>'CAFE_ORDER')
       OR (coalesce(cafe_cancelled_at,topup_cancelled_at) IS NOT NULL
           AND (status<>'FAILED' OR payment_gateway<>'PAYHERE' OR paid_at IS NOT NULL)))
  THEN RAISE EXCEPTION 'Missing expansion or incompatible historical evidence'; END IF;
END;
$check$;

CREATE TEMP TABLE payment_evidence ON COMMIT DROP AS
 SELECT id,topup_request_key AS request_key,coalesce(cafe_cancelled_at,topup_cancelled_at) AS cancelled_at
 FROM public.payments WHERE topup_request_key IS NOT NULL OR cafe_cancelled_at IS NOT NULL OR topup_cancelled_at IS NOT NULL;

-- Renames preserve column ACLs and the customer/key unique index. PostgreSQL
-- keeps the restricted checkout view's public alias and both view OIDs intact.
ALTER TABLE public.payments RENAME COLUMN topup_request_key TO request_key;
ALTER INDEX public.payments_customer_topup_request RENAME TO payments_customer_request;
ALTER TABLE public.payments RENAME COLUMN cafe_cancelled_at TO cancelled_at;
ALTER TABLE public.payments DROP CONSTRAINT cafe_cancelled_failure,
  ADD CONSTRAINT payments_cancelled_failure CHECK (cancelled_at IS NULL OR
    (payment_type IN ('TOPUP','CAFE_ORDER') AND payment_gateway='PAYHERE'
      AND status='FAILED' AND paid_at IS NULL)),
  ADD CONSTRAINT payments_request_scope CHECK (request_key IS NULL OR payment_type='TOPUP');
UPDATE public.payments SET cancelled_at=topup_cancelled_at WHERE topup_cancelled_at IS NOT NULL;

-- Caller verifies the signed notification, merchant, currency and amount first.
-- This operation cannot settle, credit, reopen or affect another module.
CREATE OR REPLACE FUNCTION public.finish_unsuccessful_topup(merchant_ref text, cancelled boolean)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $body$
BEGIN
  IF cancelled IS NULL OR merchant_ref IS NULL THEN RAISE EXCEPTION 'Missing payment outcome'; END IF;
  UPDATE public.payments
     SET status='FAILED', cancelled_at=CASE WHEN cancelled THEN clock_timestamp() END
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
  prior constant text := replace($predicate$p.cafe_cancelled_at IS NOT NULL
                  OR p.cafe_order_id IS NOT NULL
                  OR p.topup_request_key IS NOT NULL
                  OR p.topup_cancelled_at IS NOT NULL$predicate$, E'\r\n', E'\n');
  replacement constant text := replace($predicate$p.cancelled_at IS NOT NULL
                  OR p.cafe_order_id IS NOT NULL
                  OR p.request_key IS NOT NULL$predicate$, E'\r\n', E'\n');
BEGIN
  IF EXISTS (SELECT FROM pg_proc WHERE pronamespace='public'::regnamespace
      AND oid NOT IN (fn,'public.finish_unsuccessful_topup(text,boolean)'::regprocedure)
      AND prosrc ~ '(cafe_cancelled_at|topup_cancelled_at|topup_request_key)') THEN
    RAISE EXCEPTION 'Unreviewed payment field dependency in a routine';
  END IF;
  SELECT pg_get_functiondef(p.oid) INTO original FROM pg_proc p
    WHERE p.oid=fn AND p.proowner=current_user::regrole
      AND p.proowner=(SELECT relowner FROM pg_class WHERE oid='public.bookings'::regclass)
      AND p.prosecdef AND p.proretset AND p.prorettype='uuid'::regtype
      AND p.provolatile='s' AND p.prolang=(SELECT oid FROM pg_language WHERE lanname='sql');
  IF original IS NULL OR position(prior in original)=0
    OR regexp_count(original,'(cafe_cancelled_at|topup_request_key|topup_cancelled_at)')<>3
    OR original ~ '\mp[.](request_key|cancelled_at)' THEN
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
  IF EXISTS (SELECT FROM pg_temp.payment_evidence e FULL JOIN
      (SELECT id,request_key,cancelled_at FROM public.payments WHERE request_key IS NOT NULL OR cancelled_at IS NOT NULL) p USING(id)
      WHERE e.id IS NULL OR p.id IS NULL OR e.request_key IS DISTINCT FROM p.request_key
        OR e.cancelled_at IS DISTINCT FROM p.cancelled_at)
    OR NOT has_column_privilege('fitpod_booking_v4','public.payments','request_key','INSERT')
    OR NOT has_column_privilege('fitpod_cafe_runtime','public.cafe_checkout_payments','cafe_cancelled_at','UPDATE')
    OR has_any_column_privilege('fitpod_cafe_runtime','public.payments','INSERT,UPDATE')
    OR has_column_privilege('fitpod_booking_v4','public.payments','cancelled_at','UPDATE')
    OR EXISTS (SELECT FROM public.cafe_checkout_payments v JOIN public.payments p ON p.id=v.id
        WHERE v.cafe_cancelled_at IS DISTINCT FROM p.cancelled_at)
  THEN RAISE EXCEPTION 'Payment verification failed'; END IF;
  PERFORM payment_status FROM public.cafe_order_finance LIMIT 1;
END;
$verify$;
ALTER TABLE public.payments DROP COLUMN topup_cancelled_at RESTRICT;
COMMIT;
