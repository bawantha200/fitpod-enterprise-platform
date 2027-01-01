BEGIN;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='60s';
DO $target$
BEGIN
  IF ((current_database()='postgres' AND current_user='fitpod_fixture' AND inet_server_addr()='127.0.0.1'::inet)
    OR (current_database()='fitpod_db' AND current_user='neondb_owner' AND session_user=current_user
      AND current_setting('neon.project_id',true)='young-morning-07785860'
      AND current_setting('neon.branch_id',true)='br-green-sunset-ao1gag58'
      AND current_setting('fitpod.team_integration_approval',true)='apply-payment-lifecycle')) IS NOT TRUE
  THEN RAISE EXCEPTION 'Unexpected payment lifecycle target or approval'; END IF;
END $target$;

LOCK TABLE public.payments IN ACCESS EXCLUSIVE MODE;
ALTER TABLE public.payments DROP CONSTRAINT payments_status_check, DROP CONSTRAINT payments_cancelled_failure,
  ADD COLUMN payment_expires_at timestamptz;

-- The prior constraint limited this marker to signed TOPUP and Café cancellations.
UPDATE public.payments SET status='CANCELLED'
 WHERE status='FAILED' AND cancelled_at IS NOT NULL AND paid_at IS NULL
   AND payment_gateway='PAYHERE' AND payment_type IN ('TOPUP','CAFE_ORDER');

ALTER TABLE public.payments
  ADD CONSTRAINT payments_status_check CHECK (status IN ('PENDING','SUCCESS','FAILED','CANCELLED','EXPIRED')),
  ADD CONSTRAINT payments_cancelled_evidence CHECK (
    (status<>'CANCELLED' OR (cancelled_at IS NOT NULL AND paid_at IS NULL))
    AND (cancelled_at IS NULL OR status IN ('CANCELLED','SUCCESS'))),
  ADD CONSTRAINT payments_expired_evidence CHECK (
    status<>'EXPIRED' OR (payment_expires_at IS NOT NULL AND payment_gateway IS DISTINCT FROM 'PAYHERE' AND paid_at IS NULL));

CREATE TABLE public.payhere_payment_review (
  payment_id uuid NOT NULL REFERENCES public.payments(id) ON DELETE RESTRICT,
  event text NOT NULL CHECK (event IN ('CHARGEBACK','LATE_SUCCESS')),
  received_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (payment_id,event)
);
REVOKE ALL ON public.payhere_payment_review FROM PUBLIC;
CREATE TABLE public.payment_lifecycle_baseline (finance_view text NOT NULL);
REVOKE ALL ON public.payment_lifecycle_baseline FROM PUBLIC;

-- Only the signed callback handlers call this routine, after checking their
-- provider signature and currency. It neither settles nor reverses money.
CREATE FUNCTION public.record_payhere_payment_review(ref text, kind text, expected_amount numeric, reason text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $fn$
DECLARE payment uuid;
BEGIN
  IF (kind IN ('TOPUP','BOOKING','CAFE_ORDER') AND reason IN ('CHARGEBACK','LATE_SUCCESS')) IS NOT TRUE
  THEN RAISE EXCEPTION 'Unsupported PayHere review'; END IF;
  IF NOT (session_user='neondb_owner'
    OR (current_database()='postgres' AND session_user='fitpod_fixture')
    OR (session_user='fitpod_booking_v4' AND kind IN ('TOPUP','BOOKING'))
    OR (session_user='fitpod_cafe_runtime' AND kind='CAFE_ORDER'))
  THEN RAISE EXCEPTION 'PayHere review outside runtime scope' USING ERRCODE='42501'; END IF;
  SELECT id INTO payment FROM public.payments WHERE merchant_order_id=ref
    AND payment_type=kind AND payment_gateway='PAYHERE' AND amount=expected_amount FOR UPDATE;
  IF NOT FOUND THEN RETURN false; END IF;
  IF (SELECT count(*) FROM public.payments WHERE merchant_order_id=ref AND payment_gateway='PAYHERE')<>1
  THEN RAISE EXCEPTION 'Ambiguous PayHere reference'; END IF;
  INSERT INTO public.payhere_payment_review(payment_id,event) VALUES (payment,reason) ON CONFLICT DO NOTHING;
  RETURN true;
END $fn$;
REVOKE ALL ON FUNCTION public.record_payhere_payment_review(text,text,numeric,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.record_payhere_payment_review(text,text,numeric,text) TO fitpod_booking_v4,fitpod_cafe_runtime;

CREATE FUNCTION public.guard_payment_lifecycle() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $fn$
BEGIN
  IF TG_OP='UPDATE' THEN
    IF NEW.status IS NOT DISTINCT FROM OLD.status THEN RETURN NEW; END IF;
    IF NOT (OLD.status='PENDING' OR (OLD.status IN ('FAILED','CANCELLED','EXPIRED') AND NEW.status='SUCCESS'))
       OR NEW.status='PENDING' THEN
      RAISE EXCEPTION 'Invalid payment transition' USING ERRCODE='23514';
    END IF;
    IF EXISTS(SELECT FROM public.payhere_payment_review WHERE payment_id=OLD.id AND event='CHARGEBACK') THEN
      RAISE EXCEPTION 'Payment requires chargeback reconciliation' USING ERRCODE='23514';
    END IF;
  END IF;
  IF NEW.status='EXPIRED' AND (
    NOT coalesce(NEW.payment_expires_at<=clock_timestamp(),false) OR NEW.payment_gateway='PAYHERE'
    OR NEW.gateway_transaction_id IS NOT NULL OR EXISTS (
      SELECT FROM public.wallet_transactions WHERE payment_id=NEW.id
    )
  ) THEN
    RAISE EXCEPTION 'Payment cannot safely expire' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $fn$;
REVOKE ALL ON FUNCTION public.guard_payment_lifecycle() FROM PUBLIC;
CREATE TRIGGER guard_payment_lifecycle BEFORE INSERT OR UPDATE OF status ON public.payments
  FOR EACH ROW EXECUTE FUNCTION public.guard_payment_lifecycle();

CREATE OR REPLACE FUNCTION public.finish_unsuccessful_topup(merchant_ref text, cancelled boolean)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $fn$
BEGIN
  IF cancelled IS NULL OR merchant_ref IS NULL THEN RAISE EXCEPTION 'Missing payment outcome'; END IF;
  UPDATE public.payments SET status=CASE WHEN cancelled THEN 'CANCELLED' ELSE 'FAILED' END,
    cancelled_at=CASE WHEN cancelled THEN clock_timestamp() END
   WHERE merchant_order_id=merchant_ref AND payment_type='TOPUP' AND payment_gateway='PAYHERE' AND status='PENDING';
  IF (SELECT count(*) FROM public.payments WHERE merchant_order_id=merchant_ref)>1
  THEN RAISE EXCEPTION 'Ambiguous merchant reference'; END IF;
END $fn$;

CREATE FUNCTION public.cancel_payhere_booking_payment(target uuid)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $fn$
  UPDATE public.payments SET status='CANCELLED',cancelled_at=clock_timestamp()
  WHERE id=target AND payment_type='BOOKING' AND payment_gateway='PAYHERE' AND status='PENDING'
$fn$;
REVOKE ALL ON FUNCTION public.cancel_payhere_booking_payment(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.cancel_payhere_booking_payment(uuid) TO fitpod_booking_v4;

-- Keep the existing projections and their ACLs. An order cancellation can
-- describe an unsubmitted checkout, but cannot override a real attempt.
DO $views$
DECLARE original text; revised text;
BEGIN
  original := pg_get_viewdef('public.cafe_order_finance'::regclass, true);
  revised := regexp_replace(original,
    $old$WHEN \(?p\.cafe_cancelled_at IS NOT NULL OR o\.status(?:::text)? = 'CANCELLED'::text\)? THEN 'CANCELLED'::text$old$,
    $new$WHEN p.status::text = 'CANCELLED' OR (p.id IS NULL AND o.status::text = 'CANCELLED') THEN 'CANCELLED'::text
            WHEN p.status::text = 'EXPIRED' THEN 'EXPIRED'::text$new$);
  IF revised=original OR regexp_count(original,'p\.cafe_cancelled_at')<>1
  THEN RAISE EXCEPTION 'Unexpected Cafe finance projection'; END IF;
  INSERT INTO public.payment_lifecycle_baseline VALUES (original);
  EXECUTE 'CREATE OR REPLACE VIEW public.cafe_order_finance AS ' || revised;
END $views$;
COMMIT;
