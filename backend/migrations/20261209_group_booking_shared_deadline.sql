BEGIN;

ALTER TABLE group_booking_workflows ADD COLUMN single_deadline boolean NOT NULL DEFAULT false;

-- The previous deadline check was unnamed. Preserve it for existing workflows.
DO $$
DECLARE previous_constraint text;
BEGIN
  SELECT conname INTO STRICT previous_constraint FROM pg_constraint
   WHERE conrelid = 'group_booking_workflows'::regclass AND contype = 'c'
     AND pg_get_constraintdef(oid) LIKE '%confirmation_expires_at%invitation_expires_at%00:05:00%';
  EXECUTE format('ALTER TABLE group_booking_workflows DROP CONSTRAINT %I', previous_constraint);
END $$;

ALTER TABLE group_booking_workflows ADD CONSTRAINT group_booking_workflows_deadlines_check CHECK (
  (single_deadline AND protocol_version = 2 AND confirmation_expires_at = invitation_expires_at)
  OR (NOT single_deadline AND confirmation_expires_at = invitation_expires_at + interval '5 minutes')
);

ALTER TABLE booking_participants ADD COLUMN accepted_at timestamptz;

COMMIT;
