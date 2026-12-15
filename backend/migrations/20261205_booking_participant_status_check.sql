-- Keep the participant lifecycle constraint aligned with the group booking
-- repository and the original group booking migration.
BEGIN;

ALTER TABLE booking_participants
  DROP CONSTRAINT IF EXISTS booking_participants_status_check;

ALTER TABLE booking_participants
  ADD CONSTRAINT booking_participants_status_check
  CHECK (status IN ('PENDING', 'ACCEPTED', 'DECLINED', 'EXPIRED', 'PAID'));

COMMIT;
