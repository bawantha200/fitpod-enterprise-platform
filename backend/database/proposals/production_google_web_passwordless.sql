-- Review only. Requires separate production approval and a verified change window.
BEGIN;
SET LOCAL lock_timeout = '2s';
SET LOCAL statement_timeout = '15s';
SET LOCAL idle_in_transaction_session_timeout = '15s';
LOCK TABLE public.users IN ACCESS EXCLUSIVE MODE;

DO $$
BEGIN
  IF (SELECT count(*) FROM pg_catalog.pg_attribute
      WHERE attrelid = 'public.users'::regclass AND attnum > 0 AND NOT attisdropped
        AND attname IN ('user_type', 'email', 'password_hash') AND attnotnull) <> 3
     OR EXISTS (SELECT 1 FROM pg_catalog.pg_attribute
                WHERE attrelid = 'public.users'::regclass AND NOT attisdropped
                  AND attname = 'email_verification_status') THEN
    RAISE EXCEPTION 'Unexpected users schema; review the Google migration baseline';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_index
     WHERE indexrelid = to_regclass('public.users_fitpod_canonical_email_unique')
       AND indrelid = 'public.users'::regclass AND indisunique AND indisvalid AND indisready
       AND indpred IS NULL AND pg_get_expr(indexprs, indrelid) IN
         ('lower(btrim((email)::text))', 'lower(btrim(email))')) THEN
    RAISE EXCEPTION 'The valid global canonical email index is required';
  END IF;
END $$;

ALTER TABLE public.users ADD COLUMN email_verification_status text;

-- Validate both constraints before relaxing the global password NOT NULL rule.
-- NULL status means no recorded verification. A passwordless account must be a
-- customer with an explicitly verified email. Existing email remains NOT NULL.
ALTER TABLE public.users
  ADD CONSTRAINT users_email_verification_status_check
    CHECK (email_verification_status IS NULL OR email_verification_status = 'verified'),
  ADD CONSTRAINT users_verified_passwordless_customer_check
    CHECK (password_hash IS NOT NULL OR (
      user_type IS NOT DISTINCT FROM 'CUSTOMER'
      AND email_verification_status IS NOT DISTINCT FROM 'verified'
    ));

ALTER TABLE public.users ALTER COLUMN password_hash DROP NOT NULL;
COMMIT;
