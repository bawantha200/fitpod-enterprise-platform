-- Separate booking lifecycle state from payment lifecycle state.
-- Normalize legacy and inconsistent booking/payment combinations before
-- tightening the status constraint.
BEGIN;

-- Lock tables in safe, consistent order (bookings then booking_participants)
-- to prevent concurrent modifications during preflight checks and migration.
LOCK TABLE bookings IN EXCLUSIVE MODE;
LOCK TABLE booking_participants IN EXCLUSIVE MODE;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
      FROM bookings
     WHERE payment_status IN ('FAILED', 'PARTIAL')
       AND (
         status = 'ACTIVE'
         OR (status = 'PENDING' AND payment_status = 'COMPLETED')
         OR (status IN ('CONFIRMED', 'COMPLETED') AND payment_status <> 'COMPLETED')
         OR (status = 'CONFIRMED' AND end_time <= CURRENT_TIMESTAMP)
       )
  ) THEN
    RAISE EXCEPTION 'Booking lifecycle migration stopped: FAILED or PARTIAL payment status requires manual lifecycle review.';
  END IF;

  IF EXISTS (
    SELECT 1
      FROM bookings b
     WHERE b.booking_type = 'SHARED'
       AND b.payment_status = 'COMPLETED'
       AND (
         b.status IN ('ACTIVE', 'PENDING')
         OR (b.status = 'CONFIRMED' AND b.end_time <= CURRENT_TIMESTAMP)
       )
       AND (
         NOT EXISTS (
           SELECT 1 FROM booking_participants bp WHERE bp.booking_id = b.id
         )
         OR EXISTS (
           SELECT 1
             FROM booking_participants bp
            WHERE bp.booking_id = b.id AND bp.status IS DISTINCT FROM 'ACCEPTED'
         )
       )
  ) THEN
    RAISE EXCEPTION 'Booking lifecycle migration stopped: a paid shared booking is not fully accepted by its participants and requires manual lifecycle review.';
  END IF;
END $$;

ALTER TABLE bookings
  DROP CONSTRAINT IF EXISTS bookings_status_check;

UPDATE bookings
   SET status = CASE
     WHEN payment_status = 'COMPLETED' AND end_time <= CURRENT_TIMESTAMP THEN 'COMPLETED'
     WHEN payment_status = 'COMPLETED' THEN 'CONFIRMED'
     WHEN hold_expires_at IS NULL OR hold_expires_at <= CURRENT_TIMESTAMP THEN 'EXPIRED'
     ELSE 'PENDING'
   END,
       updated_at = CURRENT_TIMESTAMP
 WHERE status = 'ACTIVE'
    OR (status = 'PENDING' AND payment_status = 'COMPLETED')
    OR (status IN ('CONFIRMED', 'COMPLETED') AND payment_status <> 'COMPLETED')
    OR (status = 'CONFIRMED' AND end_time <= CURRENT_TIMESTAMP);

ALTER TABLE bookings
  ADD CONSTRAINT bookings_status_check
  CHECK (status IN ('PENDING', 'CONFIRMED', 'COMPLETED', 'CANCELLED', 'EXPIRED'));

COMMIT;
