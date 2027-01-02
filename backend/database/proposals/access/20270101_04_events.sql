-- Disposable PostgreSQL only. Pending owner review. NOT approved for Neon.
BEGIN;
DO $$ BEGIN
 IF current_database() <> 'postgres' OR session_user <> 'fitpod_fixture'
    OR inet_server_addr() IS DISTINCT FROM '127.0.0.1'::inet
    OR current_setting('neon.branch_id',true) IS NOT NULL THEN
   RAISE EXCEPTION 'Disposable access fixture required';
 END IF;
END $$;
SET LOCAL ROLE fitpod_access_executor;
CREATE TABLE fitpod_access.booking_access_events (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 booking_id uuid NOT NULL REFERENCES public.bookings(id) ON DELETE RESTRICT,
 provision_id uuid NOT NULL,
 actor_customer_id uuid REFERENCES public.customer_profiles(id) ON DELETE RESTRICT,
 event_source text NOT NULL CHECK(event_source IN ('WORKER','APPLICATION','MOCK','PROVIDER')),
 event_type text NOT NULL CHECK(event_type IN ('PROVISION','REVOKE','EXPIRE','REVEAL','MOCK_KEYPAD','DEVICE_ENTRY')),
 outcome text NOT NULL CHECK(outcome IN ('REQUESTED','PENDING','CONFIRMED','DENIED','FAILED','UNKNOWN')),
 reason_code text CHECK(reason_code IN ('UNKNOWN','NOT_SENT','REJECTED','LEASE_EXPIRED','REVIEW_REQUIRED')),
 provider_event_ref text CHECK(length(provider_event_ref) BETWEEN 1 AND 128),
 occurred_at timestamptz NOT NULL, recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 FOREIGN KEY(provision_id,booking_id) REFERENCES fitpod_access.booking_access_provisions(id,booking_id) ON DELETE RESTRICT,
 CHECK((event_type='DEVICE_ENTRY')=(event_source='PROVIDER')),
 CHECK((event_type='MOCK_KEYPAD')=(event_source='MOCK')),
 CHECK((event_type='REVEAL')=(event_source='APPLICATION')),
 CHECK((provider_event_ref IS NOT NULL)=(event_source IN ('MOCK','PROVIDER'))),
 CHECK(actor_customer_id IS NULL OR event_source='APPLICATION')
);
CREATE UNIQUE INDEX access_event_once ON fitpod_access.booking_access_events(provision_id,event_source,provider_event_ref)
 WHERE provider_event_ref IS NOT NULL;
CREATE INDEX access_history ON fitpod_access.booking_access_events(booking_id,occurred_at DESC);
CREATE INDEX access_actor ON fitpod_access.booking_access_events(actor_customer_id,occurred_at DESC)
 WHERE actor_customer_id IS NOT NULL;
REVOKE ALL ON ALL TABLES IN SCHEMA fitpod_access FROM PUBLIC;
COMMIT;
