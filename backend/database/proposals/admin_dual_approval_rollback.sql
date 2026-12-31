BEGIN;
SET LOCAL lock_timeout='4s';
SELECT pg_advisory_xact_lock(46190,1);
DO $guard$
BEGIN
  IF current_database()<>'fitpod_db' OR current_setting('neon.branch_id',true) IS DISTINCT FROM 'br-late-frost-aowmpi1h'
    OR current_user<>'neondb_owner' OR session_user<>'neondb_owner' THEN
    RAISE EXCEPTION 'Wrong qualification target';
  END IF;
  LOCK TABLE public.fitpod_admin_approval,public.fitpod_admin_approval_audit IN ACCESS EXCLUSIVE MODE;
  IF EXISTS (SELECT FROM public.fitpod_admin_approval) OR EXISTS (SELECT FROM public.fitpod_admin_approval_audit) THEN
    RAISE EXCEPTION 'Approval records exist. Disable approvals and review a data-preserving rollback.';
  END IF;
END
$guard$;
CREATE OR REPLACE FUNCTION public.fitpod_admin_reset_complete(digest bytea,verifier text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $fn$
DECLARE subject uuid;
DECLARE resume text;
BEGIN
  IF verifier IS NULL OR verifier !~ '^[$]2[aby][$]10[$][./A-Za-z0-9]{53}$' THEN RETURN false; END IF;
  PERFORM pg_advisory_xact_lock(46190,1);
  UPDATE public.fitpod_admin_reset c SET completed_at=clock_timestamp(),token_digest=NULL
    WHERE c.token_digest=digest AND c.expires_at>clock_timestamp() AND c.delivery='accepted' AND c.completed_at IS NULL
    RETURNING c.user_id,c.resume_status INTO subject,resume;
  IF NOT FOUND THEN RETURN false; END IF;
  -- The current account column uses the same text statuses as Phase 04.3.
  UPDATE public.users u SET password_hash=verifier,
    account_status=CASE WHEN resume='ACTIVE' THEN 'ACTIVE' ELSE 'SUSPENDED' END,
    updated_at=greatest(clock_timestamp(),u.updated_at+interval '1 microsecond')
    WHERE u.id=subject AND u.user_type='STAFF' AND u.deleted_at IS NULL AND u.account_status='SUSPENDED'
      AND u.password_hash='!admin-reset-pending' AND EXISTS (
        SELECT FROM public.staff_profiles sp JOIN public.roles r ON r.id=sp.role_id
        JOIN public.staff_roles sr ON sr.staff_profile_id=sp.id AND sr.role_id=r.id
        WHERE sp.user_id=u.id AND r.name=r.code AND r.code='SYSTEM_ADMIN' AND r.is_system AND r.is_active
          AND (SELECT count(*) FROM public.role_permissions rp JOIN public.permissions p ON p.id=rp.permission_id
            WHERE rp.role_id=r.id AND p.module='admin' AND p.is_active AND NOT p.is_operationally_assignable)=11
      );
  IF NOT FOUND THEN RAISE EXCEPTION 'Reset account changed' USING ERRCODE='23514'; END IF;
  INSERT INTO public.fitpod_admin_lifecycle_audit(actor_id,target_id,action) VALUES (subject,subject,'admin.reset_completed');
  RETURN true;
END
$fn$;
DROP VIEW public.fitpod_admin_approval_audit_read,public.fitpod_admin_approval_read;
DROP FUNCTION public.fitpod_admin_approval_change(uuid,uuid,uuid,jsonb,bytea),
  public.fitpod_admin_approval_target(uuid,text,timestamptz),public.fitpod_admin_approval_eligible(uuid);
DROP TABLE public.fitpod_admin_approval_audit,public.fitpod_admin_approval;
COMMIT;
