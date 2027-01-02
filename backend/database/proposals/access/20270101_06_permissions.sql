-- Disposable PostgreSQL only. Pending owner review. NOT approved for Neon.
BEGIN;
DO $$ BEGIN
 IF current_database() <> 'postgres' OR session_user <> 'fitpod_fixture'
    OR inet_server_addr() IS DISTINCT FROM '127.0.0.1'::inet
    OR current_setting('neon.branch_id',true) IS NOT NULL THEN
   RAISE EXCEPTION 'Disposable access fixture required';
 END IF;
END $$;
GRANT EXECUTE ON FUNCTION fitpod_access.presentation(uuid) TO fitpod_booking_v4;
GRANT USAGE ON SCHEMA fitpod_access TO fitpod_access_worker,fitpod_booking_v4;
GRANT EXECUTE ON FUNCTION fitpod_access.enqueue(uuid),fitpod_access.cancel(uuid) TO fitpod_booking_v4;
GRANT EXECUTE ON FUNCTION fitpod_access.claim(),fitpod_access.credential(uuid,uuid,uuid),
 fitpod_access.finish(uuid,uuid,uuid,text),fitpod_access.mock_event(uuid,uuid,text,boolean,timestamptz)
 TO fitpod_access_worker;
COMMIT;
