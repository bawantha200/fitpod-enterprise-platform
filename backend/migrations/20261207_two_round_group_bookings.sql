BEGIN;

ALTER TABLE group_booking_workflows
  ADD COLUMN protocol_version smallint NOT NULL DEFAULT 1 CHECK (protocol_version IN (1, 2)),
  ADD COLUMN round_number smallint NOT NULL DEFAULT 1 CHECK (round_number IN (1, 2)),
  ADD COLUMN request_key uuid UNIQUE,
  ADD COLUMN request_fingerprint text,
  ADD COLUMN ready_at timestamptz,
  ADD CHECK ((protocol_version = 1 AND request_key IS NULL AND request_fingerprint IS NULL)
          OR (protocol_version = 2 AND request_key IS NOT NULL AND request_fingerprint IS NOT NULL));

CREATE TABLE group_booking_round_authorizations (
  participant_id uuid REFERENCES booking_participants(id) ON DELETE CASCADE,
  round_number smallint CHECK (round_number IN (1, 2)),
  amount_cents bigint NOT NULL CHECK (amount_cents > 0),
  authorized_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (participant_id, round_number)
);

CREATE TABLE group_booking_events (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  booking_id uuid NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
  recipient_id uuid NOT NULL REFERENCES customer_profiles(id),
  subject_id uuid NOT NULL REFERENCES booking_participants(id) ON DELETE CASCADE,
  round_number smallint NOT NULL CHECK (round_number IN (1, 2)),
  event_type text NOT NULL CHECK (event_type IN (
    'GROUP_INITIAL_INVITATION', 'GROUP_PARTICIPANT_REJECTED', 'GROUP_REVIEW_REQUIRED',
    'GROUP_UPDATED_INVITATION', 'GROUP_CANCELLED', 'GROUP_CONFIRMED'
  )),
  payload jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (booking_id, round_number, event_type, recipient_id, subject_id)
);

CREATE INDEX group_booking_ready_queue ON group_booking_workflows (ready_at)
  WHERE protocol_version = 2 AND ready_at IS NOT NULL AND phase = 'INVITING';

COMMIT;
