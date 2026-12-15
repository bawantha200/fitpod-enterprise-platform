-- Additive support for invitation-based group bookings.
-- Review and apply manually after verifying the target database.
BEGIN;

ALTER TABLE booking_settings
  ADD COLUMN IF NOT EXISTS group_booking_expiry_minutes INTEGER NOT NULL DEFAULT 10;

ALTER TABLE booking_settings
  DROP CONSTRAINT IF EXISTS booking_settings_group_booking_expiry_minutes_check;
ALTER TABLE booking_settings
  ADD CONSTRAINT booking_settings_group_booking_expiry_minutes_check
  CHECK (group_booking_expiry_minutes > 0);

ALTER TABLE booking_participants
  DROP CONSTRAINT IF EXISTS booking_participants_status_check;
ALTER TABLE booking_participants
  ADD CONSTRAINT booking_participants_status_check
  CHECK (status IN ('PENDING', 'ACCEPTED', 'DECLINED', 'EXPIRED', 'PAID'));

ALTER TABLE bookings
  DROP CONSTRAINT IF EXISTS bookings_status_check;
ALTER TABLE bookings
  ADD CONSTRAINT bookings_status_check
  CHECK (status IN ('ACTIVE', 'COMPLETED', 'CANCELLED', 'EXPIRED', 'CONFIRMED'));

COMMIT;
