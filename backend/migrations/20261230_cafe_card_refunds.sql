-- Optional, owner review required before enabling customer card refunds.
BEGIN;
CREATE TABLE public.cafe_card_refunds (
  payment_id uuid PRIMARY KEY REFERENCES public.payments(id),
  state text NOT NULL DEFAULT 'REFUND_REQUESTED' CHECK (state IN (
    'REFUND_REQUESTED','REFUND_PENDING','REFUND_PROCESSING','REFUND_PROCESSED','REFUND_FAILED')),
  requested_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  checked_at timestamptz,
  refund_number text UNIQUE
);
REVOKE ALL ON public.cafe_card_refunds FROM PUBLIC;
GRANT SELECT, INSERT(payment_id), UPDATE(state, checked_at, refund_number)
  ON public.cafe_card_refunds TO fitpod_cafe_runtime;
COMMIT;
