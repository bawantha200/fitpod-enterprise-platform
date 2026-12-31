-- Approved for the isolated Neon test branch.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '10s';

ALTER TABLE public.users
  ADD CONSTRAINT users_non_customer_password_hash_required
  CHECK (user_type = 'CUSTOMER' OR password_hash IS NOT NULL);

ALTER TABLE public.users ALTER COLUMN password_hash DROP NOT NULL;

ALTER TABLE public.users
  ADD COLUMN pending_contact_email varchar(255),
  ADD COLUMN email_verification_status text,
  ADD CONSTRAINT users_email_verification_status_check
    CHECK (email_verification_status IN ('unverified', 'verified')),
  ADD CONSTRAINT users_email_ownership_check
    CHECK (
      (
        email IS NOT NULL
        AND pending_contact_email IS NULL
        AND email_verification_status IS DISTINCT FROM 'unverified'
      )
      OR
      (
        user_type = 'CUSTOMER'
        AND email IS NULL
        AND password_hash IS NULL
        AND pending_contact_email IS NOT NULL
        AND pending_contact_email <> ''
        AND pending_contact_email = lower(btrim(pending_contact_email))
        AND email_verification_status IS NOT DISTINCT FROM 'unverified'
      )
    );

ALTER TABLE public.users ALTER COLUMN email DROP NOT NULL;

COMMIT;
