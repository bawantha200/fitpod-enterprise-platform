-- Disposable PostgreSQL only. Pending owner review. NOT approved for Neon.
BEGIN READ ONLY;
DO $$ BEGIN
 IF current_database() <> 'postgres' OR session_user <> 'fitpod_fixture'
    OR inet_server_addr() IS DISTINCT FROM '127.0.0.1'::inet
    OR current_setting('neon.branch_id',true) IS NOT NULL THEN
   RAISE EXCEPTION 'Disposable access fixture required';
 END IF;
END $$;
DO $$ BEGIN
 IF NOT EXISTS (SELECT FROM pg_constraint WHERE conrelid='public.booking_passcodes'::regclass
   AND contype='u' AND pg_get_constraintdef(oid)='UNIQUE (booking_id)')
 OR (SELECT count(*) FROM pg_trigger WHERE tgrelid='public.booking_passcodes'::regclass
   AND tgname IN ('booking_confirmation_guard','booking_confirmation_retention')
   AND tgfoid='public.keep_booking_confirmation()'::regprocedure AND tgenabled='O')<>2
 OR NOT EXISTS (SELECT FROM pg_constraint WHERE conrelid='public.pods'::regclass
   AND contype='u' AND pg_get_constraintdef(oid)='UNIQUE (tuya_device_id)')
 OR to_regprocedure('public.m026_retired_ids()') IS NULL
 OR to_regclass('public.access_logs') IS NULL THEN RAISE EXCEPTION 'Incompatible baseline'; END IF;
END $$;
COMMIT;
