BEGIN;

-- Additive only. Existing shared bookings keep their existing deadlines and lifecycle.
CREATE TABLE group_booking_workflows (
  booking_id uuid PRIMARY KEY REFERENCES bookings(id) ON DELETE CASCADE,
  invitation_expires_at timestamptz NOT NULL,
  confirmation_expires_at timestamptz NOT NULL,
  phase text NOT NULL DEFAULT 'INVITING'
    CHECK (phase IN ('INVITING', 'REVIEW', 'SETTLED', 'CANCELLED', 'EXPIRED')),
  original_total numeric(10,2) NOT NULL CHECK (original_total > 0),
  confirmed_by uuid REFERENCES customer_profiles(id),
  CHECK (confirmation_expires_at = invitation_expires_at + interval '5 minutes')
);

CREATE TABLE group_booking_participant_terms (
  participant_id uuid PRIMARY KEY REFERENCES booking_participants(id) ON DELETE CASCADE,
  original_share numeric(10,2) NOT NULL CHECK (original_share >= 0),
  authorized_max_cents bigint CHECK (authorized_max_cents > 0),
  authorized_at timestamptz,
  authorization_version text,
  removed_reason text CHECK (removed_reason IN ('REJECTED', 'EXPIRED', 'ORGANIZER_CANCELLED')),
  CHECK ((authorized_max_cents IS NULL AND authorized_at IS NULL AND authorization_version IS NULL)
      OR (authorized_max_cents IS NOT NULL AND authorized_at IS NOT NULL AND authorization_version IS NOT NULL))
);

CREATE INDEX group_booking_workflow_invitation_due
  ON group_booking_workflows(invitation_expires_at) WHERE phase = 'INVITING';
CREATE INDEX group_booking_workflow_review_due
  ON group_booking_workflows(confirmation_expires_at) WHERE phase = 'REVIEW';

-- Bound eligibility lookups per organizer across workers without storing their friends' balances.
CREATE TABLE group_booking_eligibility_limits (
  customer_id uuid PRIMARY KEY REFERENCES customer_profiles(id) ON DELETE CASCADE,
  window_started_at timestamptz NOT NULL,
  attempts integer NOT NULL CHECK (attempts BETWEEN 1 AND 12)
);

-- payments.merchant_order_id is already unique. Settlement uses GB-<booking UUID>-<customer UUID>.
COMMIT;
