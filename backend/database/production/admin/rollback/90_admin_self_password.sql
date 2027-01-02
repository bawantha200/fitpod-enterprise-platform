-- Disable this feature before rollback. Keep the changed passwords,
-- revoked sessions and audit records. Never restore an old credential.
BEGIN;
SET LOCAL lock_timeout='4s';
SET LOCAL statement_timeout='30s';
SELECT pg_advisory_xact_lock(46190,1);
DO $guard$
BEGIN
  IF current_database()<>'fitpod_db' OR current_setting('neon.branch_id',true) IS DISTINCT FROM 'br-green-sunset-ao1gag58'
    OR current_user<>'neondb_owner' OR session_user<>'neondb_owner' THEN
    RAISE EXCEPTION 'Wrong production target';
  END IF;
END
$guard$;
REVOKE EXECUTE ON FUNCTION public.fitpod_admin_change_own_password(uuid,uuid,uuid,text) FROM fitpod_admin_setup_runtime;
DROP FUNCTION public.fitpod_admin_change_own_password(uuid,uuid,uuid,text);
-- Keep the extended audit constraint so historical events remain queryable.
DO $allowlist$
DECLARE definition text := pg_get_functiondef('public.fitpod_admin_writer_isolated()'::regprocedure);
DECLARE old_entry text := '''fitpod_admin_approval_change(uuid,uuid,uuid,jsonb,bytea)''';
DECLARE new_entry text := old_entry || ', ' || '''fitpod_admin_change_own_password(uuid,uuid,uuid,text)''';
BEGIN
  IF (length(definition)-length(replace(definition,new_entry,'')))<>length(new_entry) THEN
    RAISE EXCEPTION 'Unexpected Administrator writer allowlist; review before rollback';
  END IF;
  EXECUTE replace(definition,new_entry,old_entry);
END
$allowlist$;
COMMIT;
