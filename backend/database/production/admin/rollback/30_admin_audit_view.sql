BEGIN;
SET LOCAL lock_timeout='5s';
DO $guard$
BEGIN
 IF current_database()<>'fitpod_db' OR current_setting('neon.branch_id',true) IS DISTINCT FROM 'br-green-sunset-ao1gag58' OR current_user<>'neondb_owner' OR session_user<>'neondb_owner' THEN RAISE EXCEPTION 'Wrong production target'; END IF;
 IF to_regclass('public.fitpod_administrator_audit_read') IS NULL THEN RAISE EXCEPTION 'Audit view is absent'; END IF;
END $guard$;
DROP VIEW public.fitpod_administrator_audit_read;
COMMIT;