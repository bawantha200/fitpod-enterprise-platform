BEGIN;
SET LOCAL lock_timeout = '3s';
-- Only a separately approved owner migration can replace this deployment gate.
CREATE FUNCTION public.booking_version_required() RETURNS boolean LANGUAGE sql STABLE
AS 'SELECT false';

CREATE OR REPLACE FUNCTION public.keep_booking_decision() RETURNS trigger LANGUAGE plpgsql
SET search_path=pg_catalog AS $$
DECLARE required boolean := public.booking_version_required();
BEGIN
 IF required IS NULL THEN RAISE EXCEPTION 'Missing booking mode'; END IF;
 IF NOT required AND EXISTS (SELECT FROM public.bookings WHERE configuration_revision IS NOT NULL) THEN
   RAISE EXCEPTION 'Incompatible booking rollback' USING ERRCODE='42501';
 END IF;
 IF TG_OP='INSERT' THEN
   IF required THEN
     IF session_user <> 'fitpod_booking_v4' OR current_user=session_user
        OR NEW.configuration_revision IS NULL OR NEW.configuration_decided_at IS NULL
        OR NEW.hold_expires_at IS NULL THEN
       RAISE EXCEPTION 'Restricted reservation writer required' USING ERRCODE='42501';
     END IF;
   ELSIF NEW.configuration_revision IS NOT NULL OR NEW.configuration_decided_at IS NOT NULL
      OR NEW.occupied_until IS NOT NULL OR NEW.paid_cancellation_window_minutes_snapshot IS NOT NULL THEN
     RAISE EXCEPTION 'Premature commitment' USING ERRCODE='42501';
   END IF;
   RETURN NEW;
 END IF;
 IF TG_OP IN ('TRUNCATE','DELETE') THEN
   IF required THEN RAISE EXCEPTION 'Reservation retention required' USING ERRCODE='42501'; END IF;
   RETURN OLD;
 END IF;
 IF (NEW.configuration_decided_at,NEW.configuration_revision)
     IS DISTINCT FROM (OLD.configuration_decided_at,OLD.configuration_revision) THEN
   RAISE EXCEPTION 'Immutable booking decision' USING ERRCODE='23514';
 END IF;
 IF required OR OLD.configuration_revision IS NOT NULL THEN
   IF session_user <> 'fitpod_booking_v4'
     OR (NEW.id,NEW.pod_id,NEW.customer_id,NEW.booking_type,NEW.start_time,NEW.end_time,
         NEW.total_amount,NEW.deleted_at,NEW.occupied_until,NEW.paid_cancellation_window_minutes_snapshot)
       IS DISTINCT FROM
        (OLD.id,OLD.pod_id,OLD.customer_id,OLD.booking_type,OLD.start_time,OLD.end_time,
         OLD.total_amount,OLD.deleted_at,OLD.occupied_until,OLD.paid_cancellation_window_minutes_snapshot)
     OR (NEW.status<>OLD.status AND NOT (
        (OLD.status='PENDING' AND NEW.status IN ('EXPIRED','CANCELLED','CONFIRMED'))
        OR (OLD.status='CONFIRMED' AND NEW.status IN ('COMPLETED','CANCELLED'))))
     OR (NEW.hold_expires_at IS DISTINCT FROM OLD.hold_expires_at AND NOT
         (OLD.status='PENDING' AND NEW.status='CONFIRMED' AND NEW.hold_expires_at IS NULL))
     OR (OLD.status='PENDING' AND NEW.status='CONFIRMED' AND
         (OLD.hold_expires_at IS NULL OR OLD.hold_expires_at<=clock_timestamp() OR NEW.payment_status<>'COMPLETED'))
   THEN RAISE EXCEPTION 'Invalid commitment transition' USING ERRCODE='23514'; END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER booking_delete_guard BEFORE DELETE ON public.bookings
 FOR EACH ROW EXECUTE FUNCTION public.keep_booking_decision();
CREATE TRIGGER booking_truncate_guard BEFORE TRUNCATE ON public.bookings
 FOR EACH STATEMENT EXECUTE FUNCTION public.keep_booking_decision();

-- Restricted primitive. No login receives EXECUTE from this migration.
CREATE FUNCTION public.issue_booking(customer uuid,pod uuid,kind text,starts timestamptz,
 ends timestamptz,price numeric,expected bigint,buffer_minutes integer,entitlement integer,deadline integer)
RETURNS public.bookings LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE v bigint; decided timestamptz; terms jsonb; issued public.bookings;
BEGIN
 IF public.booking_version_required() IS DISTINCT FROM true OR session_user <> 'fitpod_booking_v4'
    OR current_user=session_user THEN RAISE EXCEPTION 'Inactive writer' USING ERRCODE='42501'; END IF;
 SELECT configuration_version INTO STRICT v FROM public.booking_settings WHERE id=1 FOR SHARE;
 PERFORM 1 FROM public.pods WHERE id=pod AND status='AVAILABLE' AND deleted_at IS NULL FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Unavailable pod' USING ERRCODE='23514'; END IF;
 decided := clock_timestamp();
 IF expected IS DISTINCT FROM v OR
    (SELECT count(*) FROM public.booking_configuration_revisions)<>v OR
    (SELECT max(revision_number) FROM public.booking_configuration_revisions) IS DISTINCT FROM v OR
    EXISTS(SELECT FROM public.booking_configuration_revisions WHERE recorded_at>decided) THEN
   RAISE EXCEPTION 'Invalid booking revision' USING ERRCODE='23514';
 END IF;
 WITH heads AS (
   SELECT DISTINCT ON(change_id) * FROM public.booking_configuration_revisions
    ORDER BY change_id,revision_number DESC
 ), applicable AS (
   SELECT k,val,activates_at,revision_number FROM heads h
   CROSS JOIN LATERAL jsonb_each(h.changes) e(k,val)
   WHERE event_type<>'CANCEL' AND CASE WHEN k IN ('changeoverDurationMinutes','availabilityIntervalMinutes')
     THEN effective_date <= (starts AT TIME ZONE 'Asia/Colombo')::date ELSE activates_at<=decided END
 )
 SELECT jsonb_object_agg(k,val ORDER BY activates_at,revision_number) INTO terms FROM applicable;
 IF buffer_minutes IS NULL OR entitlement IS NULL OR deadline IS NULL OR
    buffer_minutes IS DISTINCT FROM (terms->>'changeoverDurationMinutes')::int OR
    entitlement IS DISTINCT FROM (terms->>'paidCancellationWindowMinutes')::int OR
    deadline IS DISTINCT FROM (terms->>CASE WHEN kind='SOLO' THEN 'soloHoldMinutes' ELSE 'groupSharedDeadlineMinutes' END)::int OR
    buffer_minutes NOT BETWEEN 5 AND 60 OR buffer_minutes%5<>0 OR
    entitlement NOT BETWEEN 15 AND 240 OR entitlement%15<>0 OR
    NOT (CASE WHEN kind='SOLO' THEN deadline BETWEEN 4 AND 15 ELSE deadline BETWEEN 5 AND 30 END) OR
    coalesce((terms->>'availabilityIntervalMinutes')::int,0) NOT IN (10,15,30) OR
    starts<=decided OR NOT isfinite(ends) OR
    (starts AT TIME ZONE 'Asia/Colombo')::date - (decided AT TIME ZONE 'Asia/Colombo')::date
      > (terms->>'maxAdvanceBookingDays')::int THEN
   RAISE EXCEPTION 'Invalid booking terms' USING ERRCODE='23514';
 END IF;
 IF EXISTS (SELECT FROM public.bookings b WHERE b.pod_id=pod AND b.deleted_at IS NULL
    AND (b.status IN ('CONFIRMED','COMPLETED') OR
         (b.status='PENDING' AND (b.hold_expires_at IS NULL OR b.hold_expires_at>decided)))
    AND (b.occupied_until IS NULL OR b.paid_cancellation_window_minutes_snapshot IS NULL OR
         (b.start_time<ends+make_interval(mins=>buffer_minutes) AND b.occupied_until>starts))) THEN
   RAISE EXCEPTION 'Unresolved or conflicting booking' USING ERRCODE='23514';
 END IF;
 INSERT INTO public.bookings(customer_id,pod_id,booking_type,start_time,end_time,total_amount,
    configuration_decided_at,configuration_revision,occupied_until,paid_cancellation_window_minutes_snapshot,hold_expires_at)
 VALUES(customer,pod,kind,starts,ends,price,decided,v,ends+make_interval(mins=>buffer_minutes),
        entitlement,decided+make_interval(mins=>deadline)) RETURNING * INTO issued;
 RETURN issued;
END $$;
REVOKE ALL ON FUNCTION public.issue_booking FROM PUBLIC;
CREATE INDEX booking_issued_revision ON public.bookings(configuration_revision)
 WHERE configuration_revision IS NOT NULL;
CREATE FUNCTION public.check_shared_commitment() RETURNS trigger LANGUAGE plpgsql
SET search_path=pg_catalog AS $$
BEGIN
 IF NEW.configuration_revision IS NOT NULL AND NEW.booking_type='SHARED' AND NOT EXISTS (
    SELECT FROM public.group_booking_workflows g WHERE g.booking_id=NEW.id AND g.single_deadline
      AND g.invitation_expires_at=NEW.hold_expires_at AND g.confirmation_expires_at=NEW.hold_expires_at
      AND g.original_total=NEW.total_amount) THEN
   RAISE EXCEPTION 'Missing shared commitment' USING ERRCODE='23514';
 END IF;
 RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER booking_shared_commitment AFTER INSERT ON public.bookings
 DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.check_shared_commitment();

CREATE FUNCTION public.protect_group_commitment() RETURNS trigger LANGUAGE plpgsql
SET search_path=pg_catalog AS $$
BEGIN
 IF public.booking_version_required() THEN
   IF session_user <> 'fitpod_booking_v4' OR TG_OP IN ('DELETE','TRUNCATE') THEN
     RAISE EXCEPTION 'Restricted group writer required' USING ERRCODE='42501';
   END IF;
   IF TG_OP='UPDATE' AND TG_TABLE_NAME='group_booking_workflows' THEN
     IF (NEW.booking_id,NEW.original_total,NEW.invitation_expires_at,NEW.confirmation_expires_at,
         NEW.single_deadline,NEW.protocol_version,NEW.request_key,NEW.request_fingerprint)
       IS DISTINCT FROM
        (OLD.booking_id,OLD.original_total,OLD.invitation_expires_at,OLD.confirmation_expires_at,
         OLD.single_deadline,OLD.protocol_version,OLD.request_key,OLD.request_fingerprint) THEN
       RAISE EXCEPTION 'Immutable group terms' USING ERRCODE='23514';
     END IF;
   END IF;
 END IF;
 IF TG_OP='DELETE' THEN RETURN OLD; END IF;
 RETURN NEW;
END $$;
DO $$
DECLARE rel text;
BEGIN
 FOREACH rel IN ARRAY ARRAY['group_booking_workflows','booking_participants',
   'group_booking_participant_terms','group_booking_round_authorizations','group_booking_round_two_requests']
 LOOP
   EXECUTE format('CREATE TRIGGER guard_group_commitment BEFORE INSERT OR UPDATE OR DELETE ON public.%I
     FOR EACH ROW EXECUTE FUNCTION public.protect_group_commitment()',rel);
   EXECUTE format('CREATE TRIGGER guard_group_truncate BEFORE TRUNCATE ON public.%I
     FOR EACH STATEMENT EXECUTE FUNCTION public.protect_group_commitment()',rel);
 END LOOP;
END $$;
COMMIT;
