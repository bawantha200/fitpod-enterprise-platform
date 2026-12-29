-- Owner review only. Apply before deploying the Phase 04 API.
-- Legacy rows retain NULL. No change to settlement status constraints or role grants.
BEGIN;
ALTER TABLE public.payments
  ADD COLUMN IF NOT EXISTS topup_request_key uuid,
  ADD COLUMN IF NOT EXISTS topup_cancelled_at timestamptz;
CREATE UNIQUE INDEX IF NOT EXISTS payments_customer_topup_request
  ON public.payments(customer_id, topup_request_key)
  WHERE topup_request_key IS NOT NULL;
COMMIT;
