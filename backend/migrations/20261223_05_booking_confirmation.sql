BEGIN;
SET LOCAL lock_timeout = '3s';
-- A pass belongs to its parent for the lifetime of that booking.
CREATE FUNCTION public.keep_booking_confirmation() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog AS $$
BEGIN
 IF TG_OP='INSERT' THEN
   IF NEW.created_at IS DISTINCT FROM transaction_timestamp() THEN
     RAISE EXCEPTION 'Invalid confirmation timestamp' USING ERRCODE='23514';
   END IF;
   RETURN NEW;
 ELSIF TG_OP='UPDATE' THEN
   IF (NEW.created_at,NEW.booking_id) IS NOT DISTINCT FROM (OLD.created_at,OLD.booking_id)
     THEN RETURN NEW; END IF;
 ELSIF TG_OP='DELETE' THEN
   IF NOT EXISTS (SELECT 1 FROM public.bookings WHERE id=OLD.booking_id) THEN RETURN OLD; END IF;
 END IF;
 RAISE EXCEPTION 'Original confirmation required' USING ERRCODE='23514';
END $$;
CREATE TRIGGER booking_confirmation_guard BEFORE INSERT OR UPDATE OR DELETE ON public.booking_passcodes
 FOR EACH ROW EXECUTE FUNCTION public.keep_booking_confirmation();
CREATE TRIGGER booking_confirmation_retention BEFORE TRUNCATE ON public.booking_passcodes
 FOR EACH STATEMENT EXECUTE FUNCTION public.keep_booking_confirmation();
COMMIT;
