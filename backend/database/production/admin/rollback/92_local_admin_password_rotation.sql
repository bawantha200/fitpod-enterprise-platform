-- Stop the local backend first. Preserve the current writer credential and
-- expiration, all account records, and the enrollment/rotation history.
BEGIN;
DO $guard$
BEGIN
 IF current_database()<>'fitpod_db' OR current_setting('neon.branch_id',true) IS DISTINCT FROM 'br-green-sunset-ao1gag58'
  OR current_user<>'neondb_owner' OR session_user<>current_user
  OR EXISTS(SELECT FROM pg_stat_activity WHERE usename='fitpod_admin_password_runtime')
 THEN RAISE EXCEPTION 'Unsafe rotation rollback'; END IF;
END $guard$;
-- Remove the two callable renewal entry points. The protected state remains.
DROP FUNCTION public.fitpod_admin_local_password_rotation_status();
DROP FUNCTION public.fitpod_admin_local_password_rotate(text,text);
COMMIT;
