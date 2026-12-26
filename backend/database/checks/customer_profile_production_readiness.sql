-- This file is deliberately inert when passed directly to psql.
-- Run via backend/scripts/customer-profile-production-audit.cjs.
/* FITPOD_CUSTOMER_PROFILE_AUDIT
\set ON_ERROR_STOP on
BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;
SET LOCAL search_path = pg_catalog, public;
SET LOCAL statement_timeout = '8s';
SET LOCAL lock_timeout = '2s';
SET LOCAL idle_in_transaction_session_timeout = '15s';

SELECT COALESCE(current_database() = :'expected_database'
  AND current_setting('neon.branch_id', true) = :'expected_branch'
  AND current_setting('neon.endpoint_id', true) = :'expected_endpoint'
  AND current_user = :'audit_role'
  AND session_user = :'audit_role'
  AND current_role = :'audit_role'
  AND current_setting('transaction_isolation') = 'repeatable read'
  AND current_setting('transaction_read_only') = 'on', false) AS target_ok
\gset
\if :target_ok

SELECT current_database() AS database, current_setting('neon.branch_id', true) AS branch,
  current_setting('neon.endpoint_id', true) AS endpoint, current_user AS role,
  current_setting('server_version') AS postgres_version,
  (SELECT ssl FROM pg_stat_ssl WHERE pid = pg_backend_pid()) AS compute_pg_ssl,
  (SELECT version FROM pg_stat_ssl WHERE pid = pg_backend_pid()) AS compute_pg_ssl_version;

-- Inventory table/column shape without returning customer data.
SELECT t.name, c.oid IS NOT NULL AS present, c.relkind, c.relrowsecurity, c.relforcerowsecurity
FROM unnest(ARRAY['users','customer_profiles','wallets','wallet_transactions','payments','bookings',
  'booking_participants','cafe_orders','booking_payment_refunds','audit_logs','customer_profile_photos',
  'user_auth_providers','revoked_auth_sessions','direct_social_google_challenges',
  'direct_social_consumed_credentials','staff_profiles','roles','staff_roles','role_permissions',
  'staff_portal_sessions','staff_sessions','staff_refresh_tokens',
  'fitpod_staff_schema_history','fitpod_staff_activation']) t(name)
LEFT JOIN pg_class c ON c.oid = to_regclass('public.' || t.name) ORDER BY t.name;

SELECT table_name, column_name, data_type, is_nullable, column_default, character_maximum_length,
  numeric_precision, numeric_scale
FROM information_schema.columns WHERE table_schema = 'public' AND table_name IN (
  'users','customer_profiles','wallets','wallet_transactions','payments','booking_payment_refunds',
  'customer_profile_photos','user_auth_providers','revoked_auth_sessions','direct_social_google_challenges',
  'direct_social_consumed_credentials','staff_profiles','roles','staff_roles','role_permissions',
  'staff_portal_sessions','staff_sessions','staff_refresh_tokens')
ORDER BY table_name, ordinal_position;

SELECT c.relname AS table_name, k.conname, k.convalidated, pg_get_constraintdef(k.oid) AS definition
FROM pg_constraint k JOIN pg_class c ON c.oid = k.conrelid
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public' AND c.relname IN (
  'users','customer_profiles','wallets','wallet_transactions','payments','booking_payment_refunds',
  'customer_profile_photos','user_auth_providers','revoked_auth_sessions','direct_social_google_challenges',
  'direct_social_consumed_credentials','staff_profiles','roles','staff_roles','role_permissions',
  'staff_portal_sessions','staff_sessions','staff_refresh_tokens')
ORDER BY c.relname, k.conname;

SELECT t.relname AS table_name, i.relname AS index_name, x.indisunique, x.indisvalid,
  x.indisready, pg_get_indexdef(i.oid) AS definition
FROM pg_index x JOIN pg_class t ON t.oid = x.indrelid JOIN pg_class i ON i.oid = x.indexrelid
JOIN pg_namespace n ON n.oid = t.relnamespace
WHERE n.nspname = 'public' AND t.relname IN ('users','customer_profiles','wallets','user_auth_providers',
  'revoked_auth_sessions','direct_social_google_challenges','direct_social_consumed_credentials','customer_profile_photos')
ORDER BY t.relname, i.relname;

SELECT c.relname AS table_name, t.tgname, t.tgenabled, fn.proname AS function_name,
  fn.prosecdef AS security_definer, pg_get_userbyid(fn.proowner) AS function_owner,
  t.tgtype AS trigger_event_mask, t.tgnargs AS argument_count,
  ARRAY(SELECT a.attname FROM pg_attribute a WHERE a.attrelid = c.oid AND a.attnum = ANY(t.tgattr)) AS update_columns
FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid JOIN pg_proc fn ON fn.oid = t.tgfoid
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public' AND NOT t.tgisinternal AND c.relname IN (
  'users','customer_profiles','customer_profile_photos','wallets','staff_profiles','roles','staff_roles',
  'role_permissions','staff_portal_sessions','staff_sessions','staff_refresh_tokens')
ORDER BY c.relname, t.tgname;

SELECT tablename, policyname, cmd, roles FROM pg_policies WHERE schemaname = 'public'
AND tablename IN ('users','customer_profiles','customer_profile_photos','wallets','user_auth_providers',
  'staff_profiles','roles','staff_roles','role_permissions','staff_portal_sessions','staff_sessions','staff_refresh_tokens')
ORDER BY tablename, policyname;

-- The core relations are required. Missing core objects abort the probe.
WITH customers AS (
  SELECT u.id, u.account_status, u.deleted_at, p.id AS profile_id, w.id AS wallet_id
  FROM public.users u LEFT JOIN public.customer_profiles p ON p.user_id = u.id
  LEFT JOIN public.wallets w ON w.customer_id = p.id WHERE u.user_type = 'CUSTOMER'
)
SELECT count(*) FILTER (WHERE profile_id IS NULL) AS missing_profiles_all,
  count(*) FILTER (WHERE profile_id IS NULL AND account_status = 'ACTIVE' AND deleted_at IS NULL) AS missing_profiles_active,
  count(*) FILTER (WHERE profile_id IS NOT NULL AND wallet_id IS NULL) AS missing_wallets_all,
  count(*) FILTER (WHERE profile_id IS NOT NULL AND wallet_id IS NULL AND account_status = 'ACTIVE' AND deleted_at IS NULL) AS missing_wallets_active,
  (SELECT count(*) FROM (SELECT user_id FROM public.customer_profiles GROUP BY user_id HAVING count(*) > 1) q) AS duplicate_profile_groups,
  (SELECT count(*) FROM (SELECT customer_id FROM public.wallets GROUP BY customer_id HAVING count(*) > 1) q) AS duplicate_wallet_groups,
  (SELECT count(*) FROM public.customer_profiles p LEFT JOIN public.users u ON u.id = p.user_id
   WHERE u.id IS NULL OR u.user_type IS DISTINCT FROM 'CUSTOMER') AS orphan_or_non_customer_profiles
FROM customers;

SELECT (SELECT count(*) FROM public.wallets WHERE balance IS NULL OR balance < 0) AS invalid_wallet_balances,
  (SELECT count(*) FROM public.wallets w LEFT JOIN public.customer_profiles p ON p.id = w.customer_id WHERE p.id IS NULL) AS orphan_wallets,
  (SELECT count(*) FROM public.wallet_transactions t LEFT JOIN public.wallets w ON w.id = t.wallet_id
   WHERE w.id IS NULL) AS orphan_wallet_transactions,
  (SELECT count(*) FROM public.wallet_transactions t LEFT JOIN public.payments p ON p.id = t.payment_id
   WHERE t.payment_id IS NOT NULL AND p.id IS NULL) AS orphan_ledger_payment_references,
  (SELECT count(*) FROM public.payments p LEFT JOIN public.customer_profiles c ON c.id = p.customer_id
   WHERE c.id IS NULL) AS orphan_payments,
  (SELECT count(*) FROM public.payments p WHERE p.status = 'SUCCESS'
   AND (p.payment_type = 'TOPUP' OR (p.payment_type = 'BOOKING' AND p.payment_gateway = 'WALLET'))
   AND (SELECT count(*) FROM public.wallet_transactions t JOIN public.wallets w ON w.id = t.wallet_id
        WHERE t.payment_id = p.id AND w.customer_id = p.customer_id AND t.amount = p.amount
        AND t.transaction_type = CASE WHEN p.payment_type = 'TOPUP' THEN 'TOPUP' ELSE 'DEDUCTION' END) <> 1
   ) AS successful_wallet_payments_with_missing_or_ambiguous_ledger;

SELECT to_regclass('public.booking_payment_refunds') IS NOT NULL AS refund_present,
  to_regclass('public.audit_logs') IS NOT NULL AS audit_present,
  to_regclass('public.booking_participants') IS NOT NULL AS participants_present,
  to_regclass('public.cafe_orders') IS NOT NULL AS cafe_present,
  to_regclass('public.user_auth_providers') IS NOT NULL AS providers_present,
  to_regclass('public.staff_profiles') IS NOT NULL AS staff_profiles_present,
  to_regclass('public.fitpod_staff_schema_history') IS NOT NULL AS staff_history_present,
  to_regclass('public.fitpod_staff_activation') IS NOT NULL AS staff_activation_present,
  to_regclass('public.customer_profile_photos') IS NOT NULL AS photos_present
\gset

WITH candidates AS (
  SELECT u.id AS user_id, p.id AS profile_id FROM public.users u
  LEFT JOIN public.customer_profiles p ON p.user_id = u.id
  LEFT JOIN public.wallets w ON w.customer_id = p.id
  WHERE u.user_type = 'CUSTOMER' AND u.account_status = 'ACTIVE' AND u.deleted_at IS NULL AND w.id IS NULL
)
SELECT count(*) AS candidates,
  count(*) FILTER (WHERE EXISTS (SELECT 1 FROM public.payments p WHERE p.customer_id = c.profile_id)) AS with_payments,
  count(*) FILTER (WHERE EXISTS (SELECT 1 FROM public.bookings b WHERE b.customer_id = c.profile_id)) AS with_bookings,
  count(*) FILTER (WHERE EXISTS (SELECT 1 FROM public.wallet_transactions t
    WHERE t.reference_id IN (c.user_id,c.profile_id))) AS with_direct_ledger_references
FROM candidates c;

\if :refund_present
SELECT count(*) FILTER (WHERE p.id IS NULL OR t.id IS NULL OR w.id IS NULL
  OR w.customer_id IS DISTINCT FROM r.customer_id OR p.customer_id IS DISTINCT FROM r.customer_id
  OR r.amount IS DISTINCT FROM t.amount) AS invalid_refund_links,
  count(*) FILTER (WHERE NOT EXISTS (SELECT 1 FROM public.wallets x WHERE x.customer_id = r.customer_id))
  AS refunds_for_profiles_without_wallet
FROM public.booking_payment_refunds r LEFT JOIN public.payments p ON p.id = r.original_payment_id
LEFT JOIN public.wallet_transactions t ON t.id = r.wallet_transaction_id LEFT JOIN public.wallets w ON w.id = t.wallet_id;
\endif
\if :audit_present
SELECT count(*) AS wallet_related_audit_events FROM public.audit_logs a
WHERE concat_ws(' ',a.target_entity,a.action,a.details) ~* 'wallet';
\endif
SELECT count(*) AS possible_wallet_archive_tables FROM pg_tables WHERE schemaname = 'public'
AND tablename ~* 'wallet.*(archive|histor|delet)|(archive|histor|delet).*wallet';
\if :participants_present
SELECT count(DISTINCT b.customer_id) AS booking_participants_without_wallet
FROM public.booking_participants b JOIN public.customer_profiles p ON p.id = b.customer_id
JOIN public.users u ON u.id = p.user_id WHERE u.user_type = 'CUSTOMER'
AND NOT EXISTS (SELECT 1 FROM public.wallets w WHERE w.customer_id = p.id);
\endif
\if :cafe_present
SELECT count(DISTINCT o.customer_id) AS cafe_order_customers_without_wallet
FROM public.cafe_orders o JOIN public.customer_profiles p ON p.id = o.customer_id
JOIN public.users u ON u.id = p.user_id WHERE u.user_type = 'CUSTOMER'
AND NOT EXISTS (SELECT 1 FROM public.wallets w WHERE w.customer_id = p.id);
\endif

-- Password and email data is reduced to counts. The hash pattern is the customer app contract.
SELECT count(*) FILTER (WHERE u.user_type IS NULL) AS null_user_type,
  count(*) FILTER (WHERE u.user_type IS DISTINCT FROM 'CUSTOMER' AND u.password_hash IS NULL) AS non_customer_null_passwords,
  count(*) FILTER (WHERE u.user_type IS DISTINCT FROM 'CUSTOMER' AND NULLIF(btrim(u.password_hash), '') IS NULL) AS non_customer_missing_passwords,
  count(*) FILTER (WHERE u.user_type IS DISTINCT FROM 'CUSTOMER' AND NULLIF(btrim(u.email), '') IS NULL) AS non_customer_missing_canonical_email,
  count(*) FILTER (WHERE u.user_type = 'CUSTOMER' AND u.password_hash IS NULL) AS customers_without_password,
  count(*) FILTER (WHERE u.user_type = 'CUSTOMER' AND u.email IS NULL) AS customers_without_canonical_email,
  count(*) FILTER (WHERE to_jsonb(u)->>'email_verification_status' = 'verified') AS verified_accounts,
  count(*) FILTER (WHERE to_jsonb(u)->>'email_verification_status' IS NULL) AS verification_unknown_accounts,
  (SELECT count(*) FROM (SELECT lower(btrim(email)) FROM public.users WHERE email IS NOT NULL
    GROUP BY lower(btrim(email)) HAVING count(*) > 1) q) AS canonical_email_collision_groups
FROM public.users u;

\if :providers_present
SELECT count(*) FILTER (WHERE g.provider = 'GOOGLE') AS google_mappings,
  count(*) FILTER (WHERE g.provider = 'GOOGLE' AND to_jsonb(g)->>'direct_issuer' = 'https://accounts.google.com') AS direct_google_mappings,
  count(*) FILTER (WHERE g.provider = 'GOOGLE' AND to_jsonb(g)->>'direct_issuer' IS DISTINCT FROM 'https://accounts.google.com') AS google_mappings_requiring_provenance_review,
  count(*) FILTER (WHERE g.provider = 'GOOGLE' AND (u.id IS NULL OR u.user_type IS DISTINCT FROM 'CUSTOMER')) AS google_mappings_with_invalid_owner,
  (SELECT count(*) FROM (SELECT provider_user_id FROM public.user_auth_providers WHERE provider = 'GOOGLE'
     GROUP BY provider_user_id HAVING count(*) > 1) q) AS duplicate_google_subject_groups
FROM public.user_auth_providers g LEFT JOIN public.users u ON u.id = g.user_id;

SELECT count(*) AS active_customers_without_supported_sign_in
FROM public.users u WHERE u.user_type = 'CUSTOMER' AND u.account_status = 'ACTIVE' AND u.deleted_at IS NULL
  AND NOT coalesce(u.password_hash ~ '^\$2[aby]\$(0[4-9]|[12][0-9]|3[01])\$[./A-Za-z0-9]{53}$', false)
  AND NOT EXISTS (SELECT 1 FROM public.user_auth_providers g WHERE g.user_id = u.id
    AND g.provider = 'GOOGLE' AND to_jsonb(g)->>'direct_issuer' = 'https://accounts.google.com');
\endif

\if :staff_profiles_present
SELECT count(*) FILTER (WHERE u.id IS NULL OR u.user_type IS DISTINCT FROM 'STAFF') AS invalid_staff_profile_identities,
  count(*) FILTER (WHERE NULLIF(btrim(u.password_hash), '') IS NULL) AS staff_profiles_missing_passwords
FROM public.staff_profiles p LEFT JOIN public.users u ON u.id = p.user_id;
\endif
\if :staff_history_present
WITH expected(migration_id,sha) AS (VALUES
 ('staff_portal_shared','0124ae673ab473985490ce89d3fc4e1a058a9ea90c5a4aa69a3a76309e9924e2'),
 ('staff_management_shared','8ba6f8eaf1d273dd37a210046cf196a78abe62e41586dc2c0efa2d12146d74a7'),
 ('staff_catalogue_shared','d96d964f27682d365da2cf5fce5c0d2ffbaae30fcaf96ab94560f20e76c76f0f'),
 ('staff_cafe_order_rbac','923eeffd446c8f75ad506849bfee287e1dc325cb67feb40289135f3095b3f7d3')
)
SELECT e.migration_id, count(h.migration_id) FILTER (WHERE h.rolled_back_at IS NULL AND h.sha256 = e.sha) AS active_matching,
  count(h.migration_id) FILTER (WHERE h.rolled_back_at IS NULL AND h.sha256 IS DISTINCT FROM e.sha) AS active_mismatched
FROM expected e LEFT JOIN public.fitpod_staff_schema_history h ON h.migration_id = e.migration_id
GROUP BY e.migration_id ORDER BY e.migration_id;
\endif
\if :staff_activation_present
SELECT staff_api, expanded_authorization, management_reads, expanded_writers FROM public.fitpod_staff_activation WHERE singleton;
\endif

-- Check the configured runtime identity without SET ROLE or application login.
SELECT r.rolname, r.rolcanlogin, r.rolsuper, r.rolbypassrls,
  has_schema_privilege(r.oid, 'public', 'USAGE') AS public_schema_usage
FROM pg_roles r WHERE r.rolname IN (:'app_role', 'fitpod_staff_runtime');

-- The current profile read uses to_jsonb(u), which requires access to the full users row.
SELECT coalesce(bool_and(has_column_privilege(r.oid,c.oid,a.attnum,'SELECT')),false) AS can_read_users_composite
FROM pg_roles r JOIN pg_class c ON c.oid = to_regclass('public.users')
JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped
WHERE r.rolname = :'app_role';

WITH requirements(table_name,privilege,columns) AS (VALUES
 ('users','SELECT','id,name,email,password_hash,user_type,account_status,deleted_at'),
 ('users','INSERT','name,email,password_hash,user_type,account_status,email_verification_status'),
 ('users','UPDATE','name,password_hash,updated_at'),
 ('customer_profiles','SELECT','id,user_id,phone,date_of_birth,height,weight'),
 ('customer_profiles','INSERT','user_id,phone'),
 ('customer_profiles','UPDATE','phone,date_of_birth,height,weight,updated_at'),
 ('wallets','SELECT','customer_id,balance'), ('wallets','INSERT','customer_id,balance'),
 ('user_auth_providers','SELECT','id,user_id,provider,provider_user_id,direct_issuer'),
 ('user_auth_providers','INSERT','user_id,provider,provider_user_id'), ('user_auth_providers','UPDATE','direct_issuer'),
 ('revoked_auth_sessions','SELECT','token_hash,expires_at'), ('revoked_auth_sessions','INSERT','token_hash,expires_at'),
 ('direct_social_google_challenges','SELECT','proof_hash,nonce_hash,expires_at'),
 ('direct_social_google_challenges','INSERT','proof_hash,nonce_hash,expires_at'),
 ('direct_social_google_challenges','DELETE',NULL),
 ('direct_social_consumed_credentials','SELECT','provider,credential_hash,expires_at'),
 ('direct_social_consumed_credentials','INSERT','provider,credential_hash,expires_at'),
 ('direct_social_consumed_credentials','DELETE',NULL),
 ('customer_profile_photos','SELECT','customer_profile_id,webp_bytes'),
 ('customer_profile_photos','INSERT','customer_profile_id,webp_bytes'),
 ('customer_profile_photos','UPDATE','webp_bytes,updated_at'), ('customer_profile_photos','DELETE',NULL)
)
SELECT q.table_name,q.privilege,f.column_name,r.oid IS NOT NULL AS role_present,c.oid IS NOT NULL AS table_present,
  CASE WHEN f.column_name IS NULL THEN coalesce(has_table_privilege(r.oid,c.oid,q.privilege), false)
       WHEN a.attnum IS NULL THEN false
       ELSE coalesce(has_column_privilege(r.oid,c.oid,a.attnum,q.privilege), false) END AS allowed
FROM requirements q LEFT JOIN LATERAL unnest(string_to_array(q.columns,',')) f(column_name) ON true
LEFT JOIN pg_roles r ON r.rolname = :'app_role' LEFT JOIN pg_class c ON c.oid = to_regclass('public.'||q.table_name)
LEFT JOIN pg_attribute a ON a.attrelid = c.oid AND a.attname = f.column_name AND a.attnum > 0 AND NOT a.attisdropped
ORDER BY q.table_name,q.privilege,f.column_name;

\if :photos_present
SELECT pg_get_userbyid(c.relowner) AS owner,
  EXISTS (SELECT 1 FROM aclexplode(coalesce(c.relacl,acldefault('r',c.relowner))) a WHERE a.grantee = 0) AS public_grant,
  coalesce(has_table_privilege((SELECT oid FROM pg_roles WHERE rolname = 'fitpod_staff_runtime'),c.oid,'SELECT'),false)
    AS staff_table_select,
  coalesce(has_any_column_privilege((SELECT oid FROM pg_roles WHERE rolname = 'fitpod_staff_runtime'),c.oid,'SELECT'),false)
    AS staff_any_column_select
FROM pg_class c WHERE c.oid = 'public.customer_profile_photos'::regclass;
SELECT count(*) AS photos, count(*) FILTER (WHERE octet_length(webp_bytes) NOT BETWEEN 1 AND 262144) AS out_of_bounds_photos
FROM public.customer_profile_photos;
\endif

ROLLBACK;
\else
ROLLBACK;
SELECT 1 / 0 AS refused_unverified_production_target;
\endif
FITPOD_CUSTOMER_PROFILE_AUDIT */
