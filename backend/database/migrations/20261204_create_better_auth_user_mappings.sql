-- Purpose: map a verified Better Auth identity to one FitPod user without
-- linking accounts by matching email addresses.
--
-- Constraints:
--   * better_auth_user_id is unique, so one Better Auth identity maps once.
--   * fitpod_user_id is unique, so one FitPod user maps once.
--   * The foreign key preserves the referenced FitPod account on deletion.
--
-- Prerequisites before a separately approved execution:
--   * Confirm public.users(id) is UUID and gen_random_uuid() is available.
--   * Back up the database and verify this migration has not already run.
--   * Disable the session-exchange endpoint while applying or rolling back.
--
-- This file has not been executed. Do not remove mapping rows after accounts
-- have been linked: doing so breaks the durable identity association and can
-- make those customers unable to use their Google login.
--
-- Rollback is a manual, separately reviewed operation. Only consider dropping
-- this table if no real mappings have been created, the exchange endpoint is
-- disabled, and a backup exists. If mappings exist, do not roll back by
-- deleting them; preserve the table and plan a forward migration instead.
BEGIN;

CREATE TABLE public.better_auth_user_mappings (
  id UUID NOT NULL DEFAULT gen_random_uuid(),
  better_auth_user_id TEXT NOT NULL,
  fitpod_user_id UUID NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT better_auth_user_mappings_pkey PRIMARY KEY (id),
  CONSTRAINT better_auth_user_mappings_better_auth_user_id_key
    UNIQUE (better_auth_user_id),
  CONSTRAINT better_auth_user_mappings_fitpod_user_id_key
    UNIQUE (fitpod_user_id),
  CONSTRAINT better_auth_user_mappings_fitpod_user_id_fkey
    FOREIGN KEY (fitpod_user_id)
    REFERENCES public.users(id)
    ON DELETE RESTRICT
);

COMMIT;
