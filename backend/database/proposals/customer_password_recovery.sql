-- Approval required before production use. Deploy session readers on every runtime first.
BEGIN;
SET LOCAL lock_timeout = '2s';
SET LOCAL statement_timeout = '15s';
ALTER TABLE public.users ADD COLUMN customer_session_version uuid,
  ADD COLUMN customer_password_confirmed boolean NOT NULL DEFAULT false;
CREATE TABLE public.customer_password_resets (
  user_id uuid PRIMARY KEY REFERENCES public.users(id) ON DELETE CASCADE,
  token_hash text NOT NULL UNIQUE CHECK (length(token_hash) = 64),
  binding text NOT NULL CHECK (length(binding) = 64),
  issued_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  expires_at timestamptz NOT NULL
);
REVOKE ALL ON public.customer_password_resets FROM PUBLIC;
COMMIT;
