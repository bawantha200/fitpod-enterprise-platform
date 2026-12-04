-- FitPod social authentication identity mapping.
-- Apply once to the existing Neon database. This migration only creates the
-- provider mapping table and does not alter or remove existing account data.

CREATE TABLE IF NOT EXISTS user_auth_providers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id),
  provider VARCHAR NOT NULL,
  provider_user_id VARCHAR NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT user_auth_providers_provider_check
    CHECK (provider IN ('GOOGLE', 'FACEBOOK')),
  CONSTRAINT user_auth_providers_provider_user_id_key
    UNIQUE (provider, provider_user_id),
  CONSTRAINT user_auth_providers_user_provider_key
    UNIQUE (user_id, provider)
);
