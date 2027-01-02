-- Disposable PostgreSQL only. Pending owner review. NOT approved for Neon.
BEGIN;
DO $$ BEGIN
 IF current_database() <> 'postgres' OR session_user <> 'fitpod_fixture'
    OR inet_server_addr() IS DISTINCT FROM '127.0.0.1'::inet
    OR current_setting('neon.branch_id',true) IS NOT NULL THEN
   RAISE EXCEPTION 'Disposable access fixture required';
 END IF;
END $$;
CREATE ROLE fitpod_access_worker NOLOGIN NOINHERIT;
CREATE ROLE fitpod_access_executor NOLOGIN NOINHERIT;
CREATE SCHEMA fitpod_access AUTHORIZATION fitpod_access_executor;
REVOKE ALL ON SCHEMA fitpod_access FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO fitpod_access_executor;
GRANT REFERENCES(id) ON public.bookings, public.customer_profiles TO fitpod_access_executor;
GRANT REFERENCES(booking_id) ON public.booking_passcodes TO fitpod_access_executor;
GRANT SELECT(id,pod_id,status,payment_status,start_time,end_time,deleted_at,cancelled_at)
 ON public.bookings TO fitpod_access_executor;
GRANT SELECT(id,tuya_device_id,deleted_at) ON public.pods TO fitpod_access_executor;
GRANT SELECT(booking_id,status,valid_from,valid_until,created_at,passcode_ciphertext,passcode_iv,passcode_auth_tag)
 ON public.booking_passcodes TO fitpod_access_executor;
-- Prevent default PUBLIC EXECUTE even between installation steps.
ALTER DEFAULT PRIVILEGES FOR ROLE fitpod_access_executor REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;
COMMIT;
