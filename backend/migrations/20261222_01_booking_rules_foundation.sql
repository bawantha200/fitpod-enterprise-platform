BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '30s';

ALTER TABLE public.booking_settings
  ADD COLUMN paid_cancellation_window_minutes integer NOT NULL DEFAULT 60
    CHECK (paid_cancellation_window_minutes BETWEEN 15 AND 240 AND paid_cancellation_window_minutes % 15 = 0),
  ADD COLUMN max_advance_booking_days integer CHECK (max_advance_booking_days BETWEEN 0 AND 365),
  ADD COLUMN configuration_version bigint NOT NULL DEFAULT 1 CHECK (configuration_version > 0),
  ADD CONSTRAINT booking_rules_limits CHECK (
    availability_interval_minutes IN (5,10,15,30)
    AND hold_duration_minutes BETWEEN 3 AND 15
    AND group_booking_expiry_minutes BETWEEN 5 AND 30
    AND changeover_duration_minutes BETWEEN 0 AND 60 AND changeover_duration_minutes % 5 = 0
  );

ALTER TABLE public.booking_durations ADD CONSTRAINT booking_duration_options
  CHECK (duration_minutes BETWEEN 30 AND 180 AND duration_minutes % 15 = 0);

ALTER TABLE public.bookings
  ADD COLUMN occupied_until timestamptz CHECK (isfinite(occupied_until) AND occupied_until >= end_time),
  ADD COLUMN paid_cancellation_window_minutes_snapshot integer
    CHECK (paid_cancellation_window_minutes_snapshot > 0);

CREATE FUNCTION public.guard_booking_commitments() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (OLD.occupied_until IS NOT NULL AND NEW.occupied_until IS DISTINCT FROM OLD.occupied_until)
     OR (OLD.paid_cancellation_window_minutes_snapshot IS NOT NULL
         AND NEW.paid_cancellation_window_minutes_snapshot IS DISTINCT FROM OLD.paid_cancellation_window_minutes_snapshot)
  THEN RAISE EXCEPTION 'Issued booking commitments are immutable' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER guard_booking_commitments BEFORE UPDATE ON public.bookings
FOR EACH ROW EXECUTE FUNCTION public.guard_booking_commitments();
COMMIT;
