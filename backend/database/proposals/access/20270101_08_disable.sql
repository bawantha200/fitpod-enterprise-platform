-- Disposable PostgreSQL only. Pending owner review. NOT approved for Neon.
BEGIN;
DO $$ BEGIN
 IF current_database() <> 'postgres' OR session_user <> 'fitpod_fixture'
    OR inet_server_addr() IS DISTINCT FROM '127.0.0.1'::inet
    OR current_setting('neon.branch_id',true) IS NOT NULL THEN
   RAISE EXCEPTION 'Disposable access fixture required';
 END IF;
END $$;
-- Stop dispatch first. Disable new intents but retain cancellation and reconciliation
-- until every credential is resolved. Never remove access evidence or the base guards.
REVOKE EXECUTE ON FUNCTION fitpod_access.enqueue(uuid) FROM fitpod_booking_v4;
-- Quiesce writers first. Unsubmitted work becomes NOT_INSTALLED. A possibly
-- submitted create keeps its key for reconciliation and subsequent removal.
REVOKE EXECUTE ON FUNCTION fitpod_access.presentation(uuid) FROM fitpod_booking_v4;
LOCK TABLE fitpod_access.booking_access_provisions IN SHARE ROW EXCLUSIVE MODE;
DO $$ DECLARE bid uuid; BEGIN
 FOR bid IN SELECT booking_id FROM fitpod_access.booking_access_provisions
   WHERE desired_state='AUTHORIZED' AND provider_state NOT IN ('EXPIRED','REVOKED','NOT_INSTALLED','CREATE_FAILED')
 LOOP
   PERFORM fitpod_access.cancel(bid);
 END LOOP;
 IF EXISTS (SELECT FROM fitpod_access.booking_access_provisions
    WHERE provider_state NOT IN ('NOT_INSTALLED','CREATE_FAILED','REVOKED','EXPIRED')) THEN
   RAISE NOTICE 'Reconciliation still required; worker and cancellation grants retained';
 ELSE
   REVOKE EXECUTE ON FUNCTION fitpod_access.cancel(uuid) FROM fitpod_booking_v4;
   REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA fitpod_access FROM fitpod_access_worker;
   REVOKE USAGE ON SCHEMA fitpod_access FROM fitpod_access_worker, fitpod_booking_v4;
 END IF;
END $$;
COMMIT;
