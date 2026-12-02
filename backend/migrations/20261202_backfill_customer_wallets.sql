-- Create zero-balance wallets for existing customer profiles that do not
-- already have one. Safe to run more than once.
INSERT INTO wallets (customer_id, balance)
SELECT cp.id, 0
  FROM customer_profiles cp
  LEFT JOIN wallets w ON w.customer_id = cp.id
 WHERE w.id IS NULL
ON CONFLICT (customer_id) DO NOTHING;
