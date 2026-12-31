BEGIN;
SET LOCAL lock_timeout='4s';
SELECT pg_advisory_xact_lock(46190,1);
DO $guard$
BEGIN
  IF current_database()<>'fitpod_db' OR current_setting('neon.branch_id',true) IS DISTINCT FROM 'br-late-frost-aowmpi1h'
    OR current_user<>'neondb_owner' OR session_user<>'neondb_owner' THEN
    RAISE EXCEPTION 'Wrong qualification target';
  END IF;
  LOCK TABLE public.fitpod_admin_reset,public.fitpod_admin_lifecycle_audit IN ACCESS EXCLUSIVE MODE;
  IF EXISTS (SELECT FROM public.fitpod_admin_reset) OR EXISTS (SELECT FROM public.fitpod_admin_lifecycle_audit) THEN
    RAISE EXCEPTION 'Lifecycle data exists. Disable lifecycle writes and review a data-preserving rollback.';
  END IF;
END
$guard$;
DROP VIEW public.fitpod_admin_reset_status_read,public.fitpod_admin_lifecycle_audit_read;
DROP TRIGGER fitpod_admin_lifecycle_keep_revoked ON public.staff_sessions;
DROP TRIGGER fitpod_admin_lifecycle_keep_revoked ON public.staff_portal_sessions;
DROP FUNCTION public.fitpod_admin_lifecycle_apply(uuid,uuid,uuid,jsonb,bytea),
  public.fitpod_admin_lifecycle_retire(uuid),public.fitpod_admin_reset_delivery(uuid,text),
  public.fitpod_admin_reset_complete(bytea,text),public.fitpod_admin_lifecycle_keep_revoked();
DROP TABLE public.fitpod_admin_lifecycle_audit,public.fitpod_admin_reset;
GRANT EXECUTE ON FUNCTION public.fitpod_admin_setup_actor(uuid,uuid) TO fitpod_admin_setup_runtime;
COMMIT;
