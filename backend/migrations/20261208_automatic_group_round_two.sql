BEGIN;

CREATE TABLE group_booking_round_two_requests (
  participant_id uuid PRIMARY KEY REFERENCES booking_participants(id) ON DELETE CASCADE,
  amount_cents bigint NOT NULL CHECK (amount_cents > 0),
  wallet_eligible_at_open boolean NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);

COMMIT;
