-- Run separately outside a transaction after verifying duplicate counts and PK/FK assumptions.
-- Existing email values and soft-deleted users are preserved. A collision prevents the new index.
SET lock_timeout = '3s';
SET statement_timeout = '5min';
CREATE UNIQUE INDEX CONCURRENTLY users_fitpod_canonical_email_unique
  ON public.users ((lower(btrim(email))));
RESET statement_timeout;
RESET lock_timeout;
