-- Proposal only. Apply after separate schema approval.
BEGIN;
SET LOCAL lock_timeout = '2s';
SET LOCAL statement_timeout = '10s';

CREATE TABLE public.customer_profile_photos (
  customer_profile_id uuid PRIMARY KEY
    REFERENCES public.customer_profiles(id) ON DELETE CASCADE,
  webp_bytes bytea NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT customer_profile_photos_size_check
    CHECK (octet_length(webp_bytes) BETWEEN 1 AND 262144)
);

COMMIT;

-- Rollback: disable photo reads and writes first. The table can be dropped
-- after verifying it is empty. Preserve existing photos before any later rollback.
