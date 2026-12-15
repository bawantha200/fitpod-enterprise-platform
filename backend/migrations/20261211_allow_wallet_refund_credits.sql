-- Refunds are wallet credits. Extend the wallet ledger constraint so they can
-- be recorded using the CREDIT transaction type already supported by history.
BEGIN;

ALTER TABLE wallet_transactions
  DROP CONSTRAINT IF EXISTS wallet_transactions_transaction_type_check;

ALTER TABLE wallet_transactions
  ADD CONSTRAINT wallet_transactions_transaction_type_check
  CHECK (transaction_type IN ('TOPUP', 'DEDUCTION', 'CREDIT'));

COMMIT;
