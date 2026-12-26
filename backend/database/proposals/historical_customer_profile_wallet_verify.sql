-- Run before and after any approved repair using a TLS-verified Neon connection.
BEGIN READ ONLY;
SET LOCAL search_path = pg_catalog, public;
SET LOCAL lock_timeout = '2s';
SET LOCAL statement_timeout = '10s';

DO $$
BEGIN
  IF current_database() <> 'fitpod_db'
     OR current_setting('neon.branch_id', true) IS DISTINCT FROM 'br-empty-thunder-aomginpm'
     OR current_setting('neon.endpoint_id', true) IS DISTINCT FROM 'ep-broad-math-aopbqy5h'
     OR current_setting('transaction_read_only') <> 'on' THEN
    RAISE EXCEPTION 'Verification requires a read-only transaction on the approved Neon test target';
  END IF;
END $$;

WITH eligible AS (
  SELECT p.id AS profile_id, w.id AS wallet_id, w.balance
  FROM public.users u
  LEFT JOIN public.customer_profiles p ON p.user_id = u.id
  LEFT JOIN public.wallets w ON w.customer_id = p.id
  WHERE u.user_type = 'CUSTOMER' AND u.account_status = 'ACTIVE' AND u.deleted_at IS NULL
    AND NOT EXISTS (SELECT 1 FROM public.staff_profiles s WHERE s.user_id = u.id)
)
SELECT count(*) FILTER (WHERE profile_id IS NULL) AS missing_profiles,
       count(*) FILTER (WHERE profile_id IS NOT NULL AND wallet_id IS NULL) AS missing_wallets,
       count(*) FILTER (WHERE wallet_id IS NOT NULL AND balance = 0) AS eligible_zero_balance_wallets,
       (SELECT count(*) FROM (SELECT user_id FROM public.customer_profiles GROUP BY user_id HAVING count(*) > 1) d)
         AS duplicate_profile_groups,
       (SELECT count(*) FROM (SELECT customer_id FROM public.wallets GROUP BY customer_id HAVING count(*) > 1) d)
         AS duplicate_wallet_groups,
       (SELECT count(*) FROM public.wallet_transactions t LEFT JOIN public.wallets w ON w.id = t.wallet_id
        WHERE w.id IS NULL) AS orphan_wallet_transactions
FROM eligible;

-- Compare these totals before and after while other test writers are idle.
SELECT (SELECT count(*) FROM public.customer_profiles) AS profile_rows,
       (SELECT count(*) FROM public.wallets) AS wallet_rows,
       (SELECT coalesce(sum(balance), 0) FROM public.wallets) AS total_wallet_balance,
       (SELECT count(*) FROM public.wallet_transactions) AS ledger_rows,
       (SELECT count(*) FROM public.payments) AS payment_rows,
       (SELECT count(*) FROM public.booking_payment_refunds) AS refund_rows,
       (SELECT count(*) FROM public.bookings) AS booking_rows,
       (SELECT count(*) FROM public.user_auth_providers WHERE provider = 'GOOGLE') AS google_mapping_rows;

ROLLBACK;
