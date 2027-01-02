-- Owner review. Provision fitpod_booking_refund_worker as a restricted role first.
BEGIN;
CREATE TABLE public.booking_card_refunds (
  payment_id uuid PRIMARY KEY REFERENCES public.payments(id),
  amount numeric(16,2) NOT NULL CHECK (amount > 0),
  state text NOT NULL DEFAULT 'REFUND_REQUESTED' CHECK (state IN
    ('REFUND_REQUESTED','REFUND_PENDING','REFUND_PROCESSING','REFUND_PROCESSED','REFUND_FAILED')),
  requested_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  submitted_at timestamptz,
  checked_at timestamptz,
  review_required boolean NOT NULL DEFAULT false,
  reference_conflict boolean NOT NULL DEFAULT false,
  gateway_refund_reference text UNIQUE CHECK (gateway_refund_reference ~ '^[0-9]{1,64}$'),
  CHECK (state <> 'REFUND_REQUESTED' OR submitted_at IS NULL),
  CHECK (NOT reference_conflict OR (review_required AND state IN ('REFUND_PENDING','REFUND_PROCESSING')))
);

CREATE FUNCTION public.check_booking_card_refund() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW.payment_id IS DISTINCT FROM OLD.payment_id
      OR NEW.amount IS DISTINCT FROM OLD.amount OR NEW.requested_at IS DISTINCT FROM OLD.requested_at
      OR (OLD.gateway_refund_reference IS NOT NULL AND NEW.gateway_refund_reference IS DISTINCT FROM OLD.gateway_refund_reference)
      OR (OLD.submitted_at IS NOT NULL AND NEW.submitted_at IS DISTINCT FROM OLD.submitted_at)
      OR (OLD.reference_conflict AND NOT NEW.reference_conflict)
      OR (OLD.state IN ('REFUND_PROCESSED','REFUND_FAILED') AND NEW IS DISTINCT FROM OLD)
      OR (NEW.state = 'REFUND_REQUESTED' AND (OLD.state <> NEW.state OR NEW.submitted_at IS NOT NULL))
      OR (OLD.state = 'REFUND_REQUESTED' AND NEW.state <> 'REFUND_REQUESTED'
        AND (NEW.state <> 'REFUND_PENDING' OR NEW.submitted_at IS NULL))
      OR (OLD.state = 'REFUND_PROCESSING' AND NEW.state = 'REFUND_PENDING')
      OR (NEW.state IN ('REFUND_PROCESSED','REFUND_FAILED') AND NEW.checked_at IS NULL)
    THEN
      RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Invalid Booking card refund transition';
    END IF;
    RETURN NEW;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.payments p JOIN public.bookings b ON b.id = p.booking_id
    WHERE p.id = NEW.payment_id AND p.customer_id = b.customer_id
      AND p.payment_type = 'BOOKING' AND p.payment_gateway = 'PAYHERE'
      AND p.status = 'SUCCESS' AND p.paid_at IS NOT NULL
      AND nullif(p.gateway_transaction_id, '') IS NOT NULL
      AND nullif(p.merchant_order_id, '') IS NOT NULL
      AND p.amount = NEW.amount
      AND b.total_amount = NEW.amount AND b.status = 'CANCELLED'
      AND b.payment_status = 'COMPLETED' AND b.deleted_at IS NULL
      AND b.cancellation_reason = 'Paid booking cancelled by customer; card refund requested.'
      AND NOT EXISTS (SELECT 1 FROM public.booking_payment_refunds r WHERE r.original_payment_id = p.id)
  ) THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Booking card refund funding could not be verified';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER check_booking_card_refund BEFORE INSERT OR UPDATE ON public.booking_card_refunds
FOR EACH ROW EXECUTE FUNCTION public.check_booking_card_refund();

CREATE VIEW public.booking_card_refund_jobs WITH (security_barrier=true) AS
SELECT r.payment_id, r.amount, r.state, r.requested_at, r.submitted_at, r.checked_at, r.reference_conflict,
       p.merchant_order_id, p.gateway_transaction_id
FROM public.booking_card_refunds r JOIN public.payments p ON p.id=r.payment_id
JOIN public.bookings b ON b.id=p.booking_id AND b.customer_id=p.customer_id
WHERE p.payment_type='BOOKING' AND p.payment_gateway='PAYHERE' AND p.status='SUCCESS'
  AND p.amount=r.amount AND b.status='CANCELLED' AND b.payment_status='COMPLETED'
  AND b.cancellation_reason='Paid booking cancelled by customer; card refund requested.';

REVOKE ALL ON public.booking_card_refunds, public.booking_card_refund_jobs FROM PUBLIC;
REVOKE ALL ON FUNCTION public.check_booking_card_refund() FROM PUBLIC;
GRANT SELECT, INSERT(payment_id, amount) ON public.booking_card_refunds TO fitpod_booking_v4;
GRANT EXECUTE ON FUNCTION public.check_booking_card_refund() TO fitpod_booking_v4, fitpod_booking_refund_worker;
GRANT SELECT, UPDATE(state, submitted_at, checked_at, gateway_refund_reference, review_required, reference_conflict)
  ON public.booking_card_refunds TO fitpod_booking_refund_worker;
GRANT SELECT ON public.booking_card_refund_jobs TO fitpod_booking_refund_worker;
GRANT SELECT ON public.booking_card_refunds TO fitpod_shared_runtime;
COMMIT;
