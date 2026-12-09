CREATE TABLE IF NOT EXISTS revoked_auth_sessions (
  token_hash CHAR(64) PRIMARY KEY,
  expires_at TIMESTAMPTZ NOT NULL
);

CREATE INDEX IF NOT EXISTS revoked_auth_sessions_expires_at_idx
  ON revoked_auth_sessions (expires_at);
