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
 IF NOT has_function_privilege('fitpod_access_worker','fitpod_access.claim()','EXECUTE')
 OR NOT has_function_privilege('fitpod_booking_v4','fitpod_access.enqueue(uuid)','EXECUTE')
 OR has_function_privilege('fitpod_access_worker','fitpod_access.enqueue(uuid)','EXECUTE')
 OR has_function_privilege('fitpod_access_worker','fitpod_access.cancel(uuid)','EXECUTE')
 OR has_function_privilege('fitpod_booking_v4','fitpod_access.claim()','EXECUTE')
 OR EXISTS(SELECT FROM pg_proc p WHERE pronamespace='fitpod_access'::regnamespace
  AND (NOT coalesce(proconfig @> ARRAY['search_path=pg_catalog'],false)
    OR EXISTS(SELECT FROM aclexplode(coalesce(proacl,acldefault('f',proowner))) WHERE grantee=0)))
 OR EXISTS(SELECT FROM pg_class c WHERE c.relnamespace IN ('public'::regnamespace,'fitpod_access'::regnamespace)
  AND relkind IN ('r','p') AND (has_any_column_privilege('fitpod_access_worker',c.oid,'SELECT,INSERT,UPDATE,REFERENCES')
   OR has_table_privilege('fitpod_access_worker',c.oid,'DELETE,TRUNCATE,TRIGGER')))
 OR NOT EXISTS(SELECT FROM pg_index WHERE indexrelid='fitpod_access.access_one_unresolved'::regclass AND indisunique AND indisvalid)
 OR NOT EXISTS(SELECT FROM pg_index WHERE indexrelid='fitpod_access.access_event_once'::regclass AND indisunique AND indisvalid)
 THEN RAISE EXCEPTION 'Access verification failed'; END IF;
END $$;
COMMIT;
