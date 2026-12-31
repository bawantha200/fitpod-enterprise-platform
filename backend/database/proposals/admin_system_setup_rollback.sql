BEGIN;
SET LOCAL lock_timeout='4s';
SELECT pg_advisory_xact_lock(46190,1);
DO $guard$
BEGIN
  IF current_database()<>'fitpod_db' OR current_setting('neon.branch_id',true) IS DISTINCT FROM 'br-late-frost-aowmpi1h'
     OR current_user<>'neondb_owner' OR session_user<>'neondb_owner' THEN
    RAISE EXCEPTION 'Wrong qualification target';
  END IF;
  LOCK TABLE public.fitpod_admin_setup,public.fitpod_admin_setup_proof,public.fitpod_admin_setup_audit IN ACCESS EXCLUSIVE MODE;
  IF EXISTS (SELECT FROM public.fitpod_admin_setup) OR EXISTS (SELECT FROM public.fitpod_admin_setup_audit)
    OR EXISTS (SELECT FROM public.fitpod_admin_setup_proof) THEN
    RAISE EXCEPTION 'Setup data exists. Disable the feature and review a data-preserving rollback.';
  END IF;
END
$guard$;
DROP VIEW public.fitpod_admin_setup_audit_read,public.fitpod_admin_setup_status_read;
DROP FUNCTION public.fitpod_admin_setup_complete(bytea,text),public.fitpod_admin_setup_status(uuid),
  public.fitpod_admin_setup_delivery(uuid,text),public.fitpod_admin_setup_issue(uuid,uuid,uuid,jsonb,bytea),
  public.fitpod_admin_setup_authorize(uuid,uuid,text,jsonb),public.fitpod_admin_setup_actor(uuid,uuid);
DROP TRIGGER fitpod_admin_setup_guard ON public.permissions;
DROP TRIGGER fitpod_admin_setup_guard ON public.role_permissions;
DROP TRIGGER fitpod_admin_setup_guard ON public.roles;
DROP TRIGGER fitpod_admin_setup_guard ON public.staff_roles;
DROP TRIGGER fitpod_admin_setup_guard ON public.staff_profiles;
DROP TRIGGER fitpod_admin_setup_guard ON public.users;
DROP FUNCTION public.fitpod_admin_setup_guard_writes();
DROP FUNCTION public.fitpod_admin_writer_isolated();
DROP TABLE public.fitpod_admin_setup_audit,public.fitpod_admin_setup,public.fitpod_admin_setup_proof;
COMMIT;

