-- Proposal for separate approval. Direct psql execution is deliberately inert.
-- An approved hostname-pinned verify-full launcher must unwrap this exact SQL.
/* FITPOD_PRODUCTION_REMEDIATION_DIAGNOSTICS
\set ON_ERROR_STOP on
BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;
SET LOCAL search_path = pg_catalog, public;
SET LOCAL statement_timeout = '8s';
SET LOCAL lock_timeout = '2s';
SET LOCAL idle_in_transaction_session_timeout = '15s';

SELECT coalesce(current_database() = 'fitpod_db'
  AND current_setting('neon.branch_id', true) = 'br-green-sunset-ao1gag58'
  AND current_setting('neon.endpoint_id', true) = 'ep-misty-wind-aop7ebup'
  AND session_user = 'neondb_owner' AND current_user = 'neondb_owner' AND current_role = 'neondb_owner'
  AND current_setting('transaction_isolation') = 'repeatable read'
  AND current_setting('transaction_read_only') = 'on', false) AS target_ok
\gset
\if :target_ok

-- Account recovery triage. Report only counts, never hashes or identifiers.
WITH flagged AS (
  SELECT u.id,
    CASE WHEN u.password_hash IS NULL THEN 'missing'
         WHEN btrim(u.password_hash) = '' THEN 'blank'
         WHEN u.password_hash ~ '^\$2' THEN 'bcrypt_like_but_unsupported'
         ELSE 'unsupported_storage_format' END AS password_state
  FROM public.users u
  WHERE u.user_type = 'CUSTOMER' AND u.account_status = 'ACTIVE' AND u.deleted_at IS NULL
    AND NOT coalesce(u.password_hash ~ '^\$2[aby]\$(0[4-9]|[12][0-9]|3[01])\$[./A-Za-z0-9]{53}$', false)
    AND NOT EXISTS (SELECT 1 FROM public.user_auth_providers g WHERE g.user_id = u.id
      AND g.provider = 'GOOGLE' AND g.direct_issuer = 'https://accounts.google.com')
)
SELECT f.password_state,
  count(*) AS affected,
  count(*) FILTER (WHERE EXISTS (SELECT 1 FROM public.user_auth_providers g WHERE g.user_id = f.id)) AS with_provider_mapping,
  count(*) FILTER (WHERE EXISTS (SELECT 1 FROM public.user_auth_providers g WHERE g.user_id = f.id AND g.provider = 'GOOGLE')) AS with_google_mapping,
  count(*) FILTER (WHERE p.id IS NOT NULL) AS with_customer_profile,
  count(*) FILTER (WHERE w.id IS NOT NULL) AS with_wallet
FROM flagged f LEFT JOIN public.customer_profiles p ON p.user_id = f.id
LEFT JOIN public.wallets w ON w.customer_id = p.id
GROUP BY f.password_state ORDER BY f.password_state;

-- Reproduce the reviewed 13-payment criterion first. Never use heuristic
-- matches below to relink rows or infer that a balance should change.
WITH reviewed_population AS (
  SELECT p.id, p.customer_id, p.booking_id, p.amount, p.created_at, p.paid_at,
    p.payment_type, p.payment_gateway,
    CASE WHEN p.payment_type = 'TOPUP' THEN 'TOPUP' ELSE 'DEDUCTION' END AS expected_type
  FROM public.payments p
  WHERE p.status = 'SUCCESS' AND (p.payment_type = 'TOPUP'
    OR (p.payment_type = 'BOOKING' AND p.payment_gateway = 'WALLET'))
), discrepancies AS (
  SELECT p.*, linked.* FROM reviewed_population p
  CROSS JOIN LATERAL (
    SELECT count(*) AS linked_rows,
      count(*) FILTER (WHERE w.customer_id = p.customer_id AND t.amount = p.amount
        AND t.transaction_type = p.expected_type) AS exact_rows,
      count(*) FILTER (WHERE w.customer_id IS DISTINCT FROM p.customer_id) AS wrong_owner_rows,
      count(*) FILTER (WHERE t.amount IS DISTINCT FROM p.amount) AS wrong_amount_rows,
      count(*) FILTER (WHERE t.transaction_type IS DISTINCT FROM p.expected_type) AS wrong_type_rows,
      count(*) FILTER (WHERE w.customer_id = p.customer_id AND t.amount = p.amount
        AND ((p.expected_type = 'TOPUP' AND upper(t.transaction_type) = 'CREDIT')
          OR (p.expected_type = 'DEDUCTION' AND upper(t.transaction_type) = 'DEBIT'))) AS alternate_type_rows,
      count(*) FILTER (WHERE t.reference_id IS DISTINCT FROM
        CASE WHEN p.payment_type = 'TOPUP' THEN p.id ELSE p.booking_id END) AS wrong_business_reference_rows
    FROM public.wallet_transactions t LEFT JOIN public.wallets w ON w.id = t.wallet_id
    WHERE t.payment_id = p.id
  ) linked
  WHERE linked.exact_rows <> 1
), evidence AS (
  SELECT d.*,
    EXISTS (SELECT 1 FROM public.booking_payment_refunds r WHERE r.original_payment_id = d.id) AS has_refund,
    alternate.reference_candidates,
    alternate.unlinked_candidates,
    alternate.other_payment_candidates,
    alternate.other_non_success_payment_candidates
  FROM discrepancies d
  CROSS JOIN LATERAL (
    SELECT count(*) AS reference_candidates,
      count(*) FILTER (WHERE t.payment_id IS NULL) AS unlinked_candidates,
      count(*) FILTER (WHERE t.payment_id IS NOT NULL) AS other_payment_candidates,
      count(*) FILTER (WHERE p2.id IS NOT NULL AND p2.status IS DISTINCT FROM 'SUCCESS')
        AS other_non_success_payment_candidates
    FROM public.wallet_transactions t JOIN public.wallets w ON w.id = t.wallet_id
    LEFT JOIN public.payments p2 ON p2.id = t.payment_id
    WHERE t.payment_id IS DISTINCT FROM d.id AND w.customer_id = d.customer_id AND t.amount = d.amount
      AND (t.transaction_type = d.expected_type OR (d.expected_type = 'TOPUP' AND upper(t.transaction_type) = 'CREDIT')
           OR (d.expected_type = 'DEDUCTION' AND upper(t.transaction_type) = 'DEBIT'))
      AND t.reference_id = CASE WHEN d.payment_type = 'TOPUP' THEN d.id ELSE d.booking_id END
      AND NOT EXISTS (SELECT 1 FROM public.booking_payment_refunds r WHERE r.wallet_transaction_id = t.id)
  ) alternate
), classified AS (
  SELECT e.*, CASE
    WHEN e.exact_rows > 1 THEN 'duplicate_exact_ledger_entries'
    WHEN e.linked_rows > 1 THEN 'multiple_linked_entries_no_exact_match'
    WHEN e.linked_rows = 1 AND e.alternate_type_rows = 1 THEN 'legacy_type_candidate'
    WHEN e.linked_rows = 1 THEN 'linked_entry_attribute_mismatch'
    WHEN e.reference_candidates > 0 THEN 'alternative_reference_candidate'
    ELSE 'no_linked_entry_or_reference_candidate'
  END AS ledger_classification
  FROM evidence e
)
SELECT payment_type, payment_gateway, ledger_classification, count(*) AS payments,
  count(*) FILTER (WHERE wrong_owner_rows > 0) AS with_wrong_wallet_owner,
  count(*) FILTER (WHERE wrong_amount_rows > 0) AS with_wrong_amount,
  count(*) FILTER (WHERE wrong_type_rows > 0) AS with_wrong_transaction_type,
  count(*) FILTER (WHERE wrong_business_reference_rows > 0) AS with_wrong_business_reference,
  count(*) FILTER (WHERE reference_candidates > 1) AS with_ambiguous_reference_candidates,
  count(*) FILTER (WHERE unlinked_candidates > 0) AS with_unlinked_reference_candidate,
  count(*) FILTER (WHERE other_payment_candidates > 0) AS with_other_payment_reference_candidate,
  count(*) FILTER (WHERE other_non_success_payment_candidates > 0) AS with_non_success_alternative_payment,
  count(*) FILTER (WHERE paid_at IS NULL) AS without_paid_timestamp,
  count(*) FILTER (WHERE has_refund) AS with_refund
FROM classified
GROUP BY payment_type, payment_gateway, ledger_classification
ORDER BY payment_type, payment_gateway, ledger_classification;

-- Distinguish candidate-specific evidence from the global set of ledger issues.
-- An absent profile is counted separately, and its UUID is used only inside
-- the database to check any direct ledger reference to the user.
WITH candidates AS (
  SELECT u.id AS user_id, p.id AS profile_id
  FROM public.users u LEFT JOIN public.customer_profiles p ON p.user_id = u.id
  LEFT JOIN public.wallets w ON w.customer_id = p.id
  WHERE u.user_type = 'CUSTOMER' AND u.account_status = 'ACTIVE' AND u.deleted_at IS NULL
    AND w.id IS NULL AND NOT EXISTS (SELECT 1 FROM public.staff_profiles s WHERE s.user_id = u.id)
), evidence AS (
  SELECT c.profile_id IS NULL AS needs_profile,
    EXISTS (SELECT 1 FROM public.payments p WHERE p.customer_id = c.profile_id) AS payment,
    EXISTS (SELECT 1 FROM public.booking_payment_refunds r WHERE r.customer_id = c.profile_id) AS refund,
    EXISTS (SELECT 1 FROM public.bookings b WHERE b.customer_id = c.profile_id) AS booking,
    EXISTS (SELECT 1 FROM public.booking_participants b WHERE b.customer_id = c.profile_id) AS participant,
    EXISTS (SELECT 1 FROM public.cafe_orders o WHERE o.customer_id = c.profile_id) AS cafe_order,
    EXISTS (SELECT 1 FROM public.wallet_transactions t WHERE t.reference_id IN (c.user_id, c.profile_id)) AS ledger_reference,
    EXISTS (SELECT 1 FROM public.audit_logs a WHERE concat_ws(' ', a.target_entity, a.action, a.details) ~* 'wallet'
      AND (position(c.user_id::text in lower(coalesce(a.details,''))) > 0
        OR position(c.profile_id::text in lower(coalesce(a.details,''))) > 0)) AS wallet_audit
  FROM candidates c
)
SELECT needs_profile, count(*) AS candidates,
  count(*) FILTER (WHERE payment) AS with_payments, count(*) FILTER (WHERE refund) AS with_refunds,
  count(*) FILTER (WHERE booking OR participant) AS with_booking_evidence,
  count(*) FILTER (WHERE cafe_order) AS with_cafe_orders,
  count(*) FILTER (WHERE ledger_reference) AS with_ledger_reference,
  count(*) FILTER (WHERE wallet_audit) AS with_wallet_audit,
  count(*) FILTER (WHERE NOT (payment OR refund OR booking OR participant OR cafe_order OR ledger_reference OR wallet_audit))
    AS without_retained_evidence
FROM evidence GROUP BY needs_profile ORDER BY needs_profile DESC;

ROLLBACK;
\else
ROLLBACK;
SELECT 1 / 0 AS refused_unverified_production_target;
\endif
FITPOD_PRODUCTION_REMEDIATION_DIAGNOSTICS */
