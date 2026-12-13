BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

CREATE TABLE public.staff_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.users (id) ON DELETE CASCADE,
  tab_selector uuid NOT NULL UNIQUE,
  portal text NOT NULL,
  role_at_issue text NOT NULL,
  created_at timestamptz NOT NULL,
  last_activity_at timestamptz NOT NULL,
  idle_expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  revocation_reason text,
  CONSTRAINT staff_sessions_staff_profile_fk
    FOREIGN KEY (user_id) REFERENCES public.staff_profiles (user_id) ON DELETE CASCADE,
  CONSTRAINT staff_sessions_admin_scope_check
    CHECK (portal = 'admin' AND role_at_issue = 'ADMIN'),
  CONSTRAINT staff_sessions_tab_selector_check
    CHECK (tab_selector::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
  CONSTRAINT staff_sessions_activity_check
    CHECK (
      isfinite(created_at) AND isfinite(last_activity_at) AND isfinite(idle_expires_at)
      AND last_activity_at >= created_at
      AND idle_expires_at = last_activity_at + interval '15 minutes'
    ),
  CONSTRAINT staff_sessions_revocation_check
    CHECK (
      (revoked_at IS NULL AND revocation_reason IS NULL)
      OR (
        revoked_at IS NOT NULL AND revocation_reason IS NOT NULL
        AND isfinite(revoked_at) AND revoked_at >= last_activity_at
        AND revocation_reason IN (
          'logout', 'idle_expired', 'refresh_reuse', 'account_suspended',
          'account_deleted', 'role_changed', 'operator_revoked'
        )
        AND (revocation_reason <> 'idle_expired' OR revoked_at >= idle_expires_at)
      )
    )
);

CREATE INDEX staff_sessions_user_id_idx ON public.staff_sessions (user_id);
CREATE INDEX staff_sessions_idle_cleanup_idx
  ON public.staff_sessions (idle_expires_at, id) WHERE revoked_at IS NULL;
CREATE INDEX staff_sessions_revoked_cleanup_idx
  ON public.staff_sessions (revoked_at, id) WHERE revoked_at IS NOT NULL;

CREATE TABLE public.staff_refresh_tokens (
  token_digest bytea PRIMARY KEY,
  session_id uuid NOT NULL REFERENCES public.staff_sessions (id) ON DELETE CASCADE,
  generation integer NOT NULL,
  issued_at timestamptz NOT NULL,
  consumed_at timestamptz,
  CONSTRAINT staff_refresh_tokens_digest_length_check CHECK (octet_length(token_digest) = 32),
  CONSTRAINT staff_refresh_tokens_generation_check CHECK (generation > 0),
  CONSTRAINT staff_refresh_tokens_session_generation_key UNIQUE (session_id, generation),
  CONSTRAINT staff_refresh_tokens_timestamp_check
    CHECK (isfinite(issued_at) AND (consumed_at IS NULL OR (isfinite(consumed_at) AND consumed_at >= issued_at)))
);

CREATE UNIQUE INDEX staff_refresh_tokens_one_unused_idx
  ON public.staff_refresh_tokens (session_id) WHERE consumed_at IS NULL;

REVOKE ALL ON TABLE public.staff_sessions, public.staff_refresh_tokens FROM PUBLIC;

COMMIT;
