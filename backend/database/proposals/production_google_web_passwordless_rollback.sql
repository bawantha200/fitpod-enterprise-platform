-- Review only. Disable new web Google provisioning and drain writers first.
-- This rollback is deliberately refused if passwordless accounts or recorded
-- verification evidence exist. Prefer a forward fix in that case.
BEGIN;
SET LOCAL lock_timeout = '2s';
SET LOCAL statement_timeout = '15s';
LOCK TABLE public.users IN ACCESS EXCLUSIVE MODE;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.users
             WHERE password_hash IS NULL OR email_verification_status IS NOT NULL) THEN
    RAISE EXCEPTION 'Rollback would break passwordless access or discard verification evidence';
  END IF;
END $$;

ALTER TABLE public.users ALTER COLUMN password_hash SET NOT NULL;
ALTER TABLE public.users
  DROP CONSTRAINT users_verified_passwordless_customer_check,
  DROP CONSTRAINT users_email_verification_status_check,
  DROP COLUMN email_verification_status RESTRICT;
COMMIT;
