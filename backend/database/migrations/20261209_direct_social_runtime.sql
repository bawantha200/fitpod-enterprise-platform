BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

-- Historical mappings stay NULL and require a separate provenance review.
ALTER TABLE public.user_auth_providers ADD COLUMN IF NOT EXISTS direct_issuer text;

CREATE TABLE IF NOT EXISTS public.direct_social_google_challenges (
  proof_hash text PRIMARY KEY CHECK (proof_hash ~ '^[0-9a-f]{64}$'),
  nonce_hash text NOT NULL CHECK (nonce_hash ~ '^[0-9a-f]{64}$'),
  expires_at timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS direct_social_google_challenges_expiry_idx
  ON public.direct_social_google_challenges (expires_at);

CREATE TABLE IF NOT EXISTS public.direct_social_consumed_credentials (
  provider text NOT NULL CHECK (provider IN ('GOOGLE', 'FACEBOOK')),
  credential_hash text NOT NULL CHECK (credential_hash ~ '^[0-9a-f]{64}$'),
  expires_at timestamptz NOT NULL,
  PRIMARY KEY (provider, credential_hash)
);
CREATE INDEX IF NOT EXISTS direct_social_consumed_credentials_expiry_idx
  ON public.direct_social_consumed_credentials (expires_at);

COMMIT;
