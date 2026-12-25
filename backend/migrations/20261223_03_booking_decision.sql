BEGIN;
SET LOCAL lock_timeout = '3s';
ALTER TABLE public.bookings
 ADD COLUMN configuration_decided_at timestamptz,
 ADD COLUMN configuration_revision bigint REFERENCES public.booking_configuration_revisions(revision_number),
 ADD CONSTRAINT booking_decision_pair CHECK (
   (configuration_decided_at IS NULL AND configuration_revision IS NULL) OR
   (configuration_decided_at IS NOT NULL AND isfinite(configuration_decided_at)
    AND configuration_revision IS NOT NULL AND occupied_until IS NOT NULL
    AND paid_cancellation_window_minutes_snapshot IS NOT NULL));
CREATE FUNCTION public.keep_booking_decision() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='INSERT' THEN
   IF NEW.configuration_revision IS NOT NULL THEN
     RAISE EXCEPTION 'Decision issuance unavailable' USING ERRCODE='42501';
   END IF;
 ELSIF (NEW.configuration_decided_at,NEW.configuration_revision)
     IS DISTINCT FROM (OLD.configuration_decided_at,OLD.configuration_revision) THEN
   RAISE EXCEPTION 'Immutable booking decision' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER booking_decision_guard BEFORE INSERT OR UPDATE ON public.bookings
 FOR EACH ROW EXECUTE FUNCTION public.keep_booking_decision();
COMMIT;
