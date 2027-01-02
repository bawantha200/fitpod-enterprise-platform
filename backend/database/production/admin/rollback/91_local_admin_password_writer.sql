-- Disable the dedicated login after stopping local backends. No credential
-- changes, session restoration or account/payment changes are performed.
BEGIN;
DO $guard$
BEGIN
 IF current_database()<>'fitpod_db' OR current_setting('neon.branch_id',true) IS DISTINCT FROM 'br-green-sunset-ao1gag58'
  OR current_user<>'neondb_owner' OR session_user<>current_user
  OR EXISTS(SELECT FROM pg_stat_activity WHERE usename='fitpod_admin_password_runtime')
 THEN RAISE EXCEPTION 'Wrong target or active local password writer'; END IF;
END $guard$;
ALTER ROLE fitpod_admin_password_runtime NOLOGIN;
COMMIT;
