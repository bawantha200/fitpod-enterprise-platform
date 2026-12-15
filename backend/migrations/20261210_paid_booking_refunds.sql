-- Stores one wallet refund receipt per original successful booking payment.
-- The wallet credit and this receipt are written in the same transaction as cancellation.
BEGIN;

CREATE TABLE IF NOT EXISTS booking_payment_refunds (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id UUID NOT NULL REFERENCES bookings(id),
  original_payment_id UUID NOT NULL,
  customer_id UUID NOT NULL REFERENCES customer_profiles(id),
  wallet_transaction_id UUID NOT NULL,
  amount NUMERIC NOT NULL CHECK (amount > 0),
  currency TEXT NOT NULL CHECK (currency = 'LKR'),
  destination TEXT NOT NULL CHECK (destination = 'FITPOD_WALLET'),
  created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT booking_payment_refunds_original_payment_fk
    FOREIGN KEY (original_payment_id) REFERENCES payments(id),
  CONSTRAINT booking_payment_refunds_original_payment_id_key UNIQUE (original_payment_id),
  CONSTRAINT booking_payment_refunds_wallet_transaction_fk
    FOREIGN KEY (wallet_transaction_id) REFERENCES wallet_transactions(id),
  CONSTRAINT booking_payment_refunds_wallet_transaction_id_key UNIQUE (wallet_transaction_id)
);

CREATE INDEX IF NOT EXISTS booking_payment_refunds_booking_customer_idx
  ON booking_payment_refunds (booking_id, customer_id);

COMMIT;
