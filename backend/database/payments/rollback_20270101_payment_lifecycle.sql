BEGIN;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='60s';
DO $target$
BEGIN
  IF ((current_database()='postgres' AND current_user='fitpod_fixture' AND inet_server_addr()='127.0.0.1'::inet)
    OR (current_database()='fitpod_db' AND current_user='neondb_owner' AND session_user=current_user
      AND current_setting('neon.project_id',true)='young-morning-07785860'
      AND current_setting('neon.branch_id',true)='br-green-sunset-ao1gag58'
      AND current_setting('fitpod.team_integration_approval',true)='rollback-payment-lifecycle')) IS NOT TRUE
  THEN RAISE EXCEPTION 'Unexpected payment lifecycle rollback target or approval'; END IF;
END $target$;
LOCK TABLE public.payments,public.payhere_payment_review IN ACCESS EXCLUSIVE MODE;
DO $evidence$
DECLARE original text;
BEGIN
  IF EXISTS(SELECT FROM public.payhere_payment_review)
    OR EXISTS(SELECT FROM public.payments WHERE payment_expires_at IS NOT NULL OR status='EXPIRED'
      OR (cancelled_at IS NOT NULL AND (status<>'CANCELLED' OR payment_gateway IS DISTINCT FROM 'PAYHERE'
        OR payment_type NOT IN ('TOPUP','CAFE_ORDER'))))
  THEN RAISE EXCEPTION 'Payment evidence cannot be represented by the old schema; use forward recovery'; END IF;
  SELECT finance_view INTO STRICT original FROM public.payment_lifecycle_baseline;
  EXECUTE 'CREATE OR REPLACE VIEW public.cafe_order_finance AS ' || original;
END $evidence$;
DROP TRIGGER guard_payment_lifecycle ON public.payments;
DROP FUNCTION public.guard_payment_lifecycle();
DROP FUNCTION public.record_payhere_payment_review(text,text,numeric,text);
DROP FUNCTION public.cancel_payhere_booking_payment(uuid);
DROP TABLE public.payhere_payment_review, public.payment_lifecycle_baseline;
ALTER TABLE public.payments DROP CONSTRAINT payments_status_check,
  DROP CONSTRAINT payments_expired_evidence, DROP CONSTRAINT payments_cancelled_evidence,
  DROP COLUMN payment_expires_at;
-- Restore the legacy encoding only for cancellations with intact timestamp evidence.
UPDATE public.payments SET status='FAILED' WHERE status='CANCELLED';
ALTER TABLE public.payments
  ADD CONSTRAINT payments_status_check CHECK (status IN ('PENDING','SUCCESS','FAILED')),
  ADD CONSTRAINT payments_cancelled_failure CHECK (cancelled_at IS NULL OR
    (payment_type IN ('TOPUP','CAFE_ORDER') AND payment_gateway='PAYHERE' AND status='FAILED' AND paid_at IS NULL));
CREATE OR REPLACE FUNCTION public.finish_unsuccessful_topup(merchant_ref text, cancelled boolean)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $fn$
BEGIN
  IF cancelled IS NULL OR merchant_ref IS NULL THEN RAISE EXCEPTION 'Missing payment outcome'; END IF;
  UPDATE public.payments SET status='FAILED',cancelled_at=CASE WHEN cancelled THEN clock_timestamp() END
  WHERE merchant_order_id=merchant_ref AND payment_type='TOPUP' AND payment_gateway='PAYHERE' AND status='PENDING';
  IF (SELECT count(*) FROM public.payments WHERE merchant_order_id=merchant_ref)>1
  THEN RAISE EXCEPTION 'Ambiguous merchant reference'; END IF;
END $fn$;
COMMIT;
