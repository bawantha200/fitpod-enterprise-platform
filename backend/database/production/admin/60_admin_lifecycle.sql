BEGIN;
SET LOCAL lock_timeout='4s';
SELECT pg_advisory_xact_lock(46190,1);
DO $guard$
BEGIN
  IF current_database()<>'fitpod_db' OR current_setting('neon.branch_id',true) IS DISTINCT FROM 'br-green-sunset-ao1gag58'
    OR current_user<>'neondb_owner' OR session_user<>'neondb_owner' THEN
    RAISE EXCEPTION 'Wrong production target';
  END IF;
  IF to_regclass('public.fitpod_admin_setup') IS NULL
    OR to_regclass('public.fitpod_admin_setup_audit_read') IS NULL
    OR to_regprocedure('public.fitpod_admin_setup_authorize(uuid,uuid,text,jsonb)') IS NULL
    OR NOT has_function_privilege('fitpod_admin_setup_runtime','public.fitpod_admin_setup_actor(uuid,uuid)','EXECUTE')
    OR NOT public.fitpod_admin_writer_isolated()
    OR has_function_privilege('fitpod_shared_runtime','public.fitpod_change_admin_role(uuid,uuid,text,text)','EXECUTE')
    OR has_function_privilege('fitpod_staff_app','public.fitpod_change_admin_role(uuid,uuid,text,text)','EXECUTE')
    OR NOT EXISTS (SELECT FROM public.fitpod_eligible_super_admins)
    OR EXISTS (SELECT FROM pg_default_acl WHERE defaclrole=current_user::regrole
      AND defaclobjtype IN ('r','f') AND defaclnamespace IN (0,'public'::regnamespace::oid))
    OR (SELECT count(*) FROM pg_trigger
      WHERE tgname='fitpod_admin_setup_guard' AND tgenabled IN ('O','A') AND tgrelid IN (
        'public.users'::regclass,'public.staff_profiles'::regclass,'public.staff_roles'::regclass,
        'public.roles'::regclass,'public.permissions'::regclass,'public.role_permissions'::regclass))<>6
    OR NOT EXISTS (SELECT FROM pg_trigger WHERE tgrelid='public.users'::regclass
      AND tgname='fitpod_retire_admin_access' AND tgenabled IN ('O','A'))
    OR (SELECT count(*) FROM pg_trigger WHERE tgname='fitpod_guard_super_admin' AND tgenabled IN ('O','A')
      AND tgrelid IN ('public.users'::regclass,'public.staff_profiles'::regclass,'public.staff_roles'::regclass,
        'public.roles'::regclass,'public.permissions'::regclass,'public.role_permissions'::regclass))<>6 THEN
    RAISE EXCEPTION 'Protected Administrator setup prerequisites not satisfied';
  END IF;
END
$guard$;

CREATE TABLE public.fitpod_admin_reset (
  user_id uuid PRIMARY KEY REFERENCES public.users(id),
  issuance_id uuid NOT NULL UNIQUE DEFAULT gen_random_uuid(),
  token_digest bytea UNIQUE CHECK (octet_length(token_digest)=32),
  expires_at timestamptz NOT NULL,
  resume_status text NOT NULL CHECK (resume_status IN ('ACTIVE','SUSPENDED')),
  delivery text NOT NULL CHECK (delivery IN ('unknown','accepted','failed')),
  completed_at timestamptz,
  CHECK ((completed_at IS NULL)=(token_digest IS NOT NULL))
);
CREATE TABLE public.fitpod_admin_lifecycle_audit (
  correlation_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id uuid NOT NULL,
  target_id uuid NOT NULL,
  action text NOT NULL CHECK (action IN ('admin.profile_updated','admin.suspended','admin.reactivated',
    'admin.reset_issued','admin.reset_reissued','admin.reset_completed','admin.sessions_revoked')),
  reason text CHECK (reason IN ('Access review','Employment change','Operator request','Credential recovery','Suspected exposure')),
  revoked_count integer CHECK (revoked_count>=0),
  occurred_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
REVOKE ALL ON public.fitpod_admin_reset,public.fitpod_admin_lifecycle_audit
  FROM PUBLIC,fitpod_shared_runtime,fitpod_staff_app,fitpod_admin_setup_runtime;

-- The caller selects and locks the user and profile before revoking. Session
-- issuance and refresh take the same identity locks before touching families.
CREATE FUNCTION public.fitpod_admin_lifecycle_retire(subject uuid)
RETURNS integer LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $fn$
DECLARE browser_tab integer;
DECLARE legacy integer;
BEGIN
  UPDATE public.staff_profiles SET admin_auth_version=gen_random_uuid() WHERE user_id=subject;
  UPDATE public.staff_sessions SET revoked_at=greatest(last_activity_at,clock_timestamp()),revocation_reason='operator_revoked'
    WHERE user_id=subject AND revoked_at IS NULL;
  GET DIAGNOSTICS browser_tab=ROW_COUNT;
  UPDATE public.staff_portal_sessions SET revoked_at=greatest(last_activity_at,clock_timestamp())
    WHERE user_id=subject AND revoked_at IS NULL;
  GET DIAGNOSTICS legacy=ROW_COUNT;
  RETURN browser_tab+legacy;
END
$fn$;

CREATE FUNCTION public.fitpod_admin_lifecycle_apply(actor uuid,sid uuid,proof uuid,request jsonb,digest bytea)
RETURNS TABLE(issuance uuid,address text,revoked_count integer)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $fn$
DECLARE subject uuid;
DECLARE operation text := request->>'operation';
DECLARE reason_text text := request->>'reason';
DECLARE target_user public.users%ROWTYPE;
DECLARE pending_reset public.fitpod_admin_reset%ROWTYPE;
DECLARE usable boolean;
DECLARE event text;
DECLARE resume text;
BEGIN
  PERFORM pg_advisory_xact_lock(46190,1);
  DELETE FROM public.fitpod_admin_setup_proof p USING public.fitpod_admin_setup_actor(actor,sid) a
    WHERE p.id=proof AND p.actor_id=actor AND p.session_id=sid AND p.auth_version=a.auth_version
      AND p.intent_digest=sha256(convert_to(request::text,'UTF8')) AND p.expires_at>clock_timestamp();
  IF NOT FOUND THEN RAISE EXCEPTION 'Fresh authorization required' USING ERRCODE='42501'; END IF;

  subject := (request->>'target')::uuid;
  IF subject IS NULL OR subject=actor THEN RAISE EXCEPTION 'Protected target denied' USING ERRCODE='42501'; END IF;
  SELECT u.* INTO target_user FROM public.users u JOIN public.staff_profiles sp ON sp.user_id=u.id
    JOIN public.roles r ON r.id=sp.role_id JOIN public.staff_roles sr ON sr.staff_profile_id=sp.id AND sr.role_id=r.id
    WHERE u.id=subject AND u.user_type='STAFF' AND u.deleted_at IS NULL AND r.name=r.code
      AND r.code='SYSTEM_ADMIN' AND r.is_system AND r.is_active
      AND (SELECT count(*) FROM public.role_permissions rp JOIN public.permissions p ON p.id=rp.permission_id
        WHERE rp.role_id=r.id AND p.module='admin' AND p.is_active AND NOT p.is_operationally_assignable)=11
    FOR UPDATE OF u,sp FOR SHARE OF r;
  IF NOT FOUND THEN RAISE EXCEPTION 'Protected target denied' USING ERRCODE='42501'; END IF;
  IF target_user.updated_at IS DISTINCT FROM (request->>'version')::timestamptz THEN
    RAISE EXCEPTION 'Administrator record changed' USING ERRCODE='P0004';
  END IF;
  IF target_user.account_status NOT IN ('ACTIVE','SUSPENDED') THEN
    RAISE EXCEPTION 'Ineligible account lifecycle' USING ERRCODE='23514';
  END IF;
  SELECT * INTO pending_reset FROM public.fitpod_admin_reset c WHERE c.user_id=subject AND c.completed_at IS NULL;
  usable := target_user.password_hash ~ '^[$]2[aby][$](0[4-9]|[12][0-9]|3[01])[$][./A-Za-z0-9]{53}$';

  IF operation='profile' THEN
    IF NOT coalesce(length(btrim(request->>'name')) BETWEEN 2 AND 150 AND (request->>'name') !~ '[[:cntrl:]]',false) THEN
      RAISE EXCEPTION 'Invalid administrator name' USING ERRCODE='22023';
    END IF;
    UPDATE public.users SET name=btrim(request->>'name') WHERE id=subject;
    event := 'admin.profile_updated';
  ELSE
    IF NOT coalesce(reason_text IN ('Access review','Employment change','Operator request','Credential recovery','Suspected exposure'),false)
      OR (operation='reset' AND reason_text NOT IN ('Credential recovery','Suspected exposure'))
      OR (operation<>'reset' AND reason_text NOT IN ('Access review','Employment change','Operator request')) THEN
      RAISE EXCEPTION 'Invalid administrative reason' USING ERRCODE='22023';
    END IF;
    IF operation='suspend' AND target_user.account_status='ACTIVE' AND usable AND pending_reset.user_id IS NULL THEN
      UPDATE public.users SET account_status='SUSPENDED' WHERE id=subject;
      event := 'admin.suspended';
    ELSIF operation='reactivate' AND target_user.account_status='SUSPENDED' AND usable AND pending_reset.user_id IS NULL
      AND NOT EXISTS (SELECT FROM public.fitpod_admin_setup s WHERE s.user_id=subject AND s.activated_at IS NULL) THEN
      UPDATE public.users SET account_status='ACTIVE' WHERE id=subject;
      event := 'admin.reactivated';
    ELSIF operation='revoke-sessions' AND target_user.account_status='ACTIVE' AND usable AND pending_reset.user_id IS NULL THEN
      revoked_count := public.fitpod_admin_lifecycle_retire(subject);
      event := 'admin.sessions_revoked';
    ELSIF operation='reset' AND digest IS NOT NULL AND octet_length(digest)=32
      AND NOT EXISTS (SELECT FROM public.fitpod_admin_setup s WHERE s.user_id=subject AND s.activated_at IS NULL)
      AND ((usable AND pending_reset.user_id IS NULL)
        OR (target_user.password_hash='!admin-reset-pending' AND target_user.account_status='SUSPENDED'
          AND pending_reset.user_id IS NOT NULL AND (pending_reset.delivery<>'unknown'
            OR pending_reset.expires_at<=clock_timestamp()+interval '14 minutes 30 seconds'))) THEN
      resume := coalesce(pending_reset.resume_status,target_user.account_status::text);
      UPDATE public.users SET account_status='SUSPENDED',password_hash='!admin-reset-pending' WHERE id=subject;
      INSERT INTO public.fitpod_admin_reset AS c(user_id,token_digest,expires_at,resume_status,delivery)
        VALUES (subject,digest,clock_timestamp()+interval '15 minutes',resume,'unknown')
        ON CONFLICT (user_id) DO UPDATE SET issuance_id=gen_random_uuid(),token_digest=EXCLUDED.token_digest,
          expires_at=EXCLUDED.expires_at,resume_status=EXCLUDED.resume_status,delivery='unknown',completed_at=NULL
        RETURNING c.issuance_id INTO issuance;
      address := target_user.email;
      event := CASE WHEN pending_reset.user_id IS NULL THEN 'admin.reset_issued' ELSE 'admin.reset_reissued' END;
    ELSE
      RAISE EXCEPTION 'Ineligible account lifecycle' USING ERRCODE='23514';
    END IF;
  END IF;
  UPDATE public.users SET updated_at=greatest(clock_timestamp(),target_user.updated_at+interval '1 microsecond')
    WHERE id=subject;
  INSERT INTO public.fitpod_admin_lifecycle_audit(actor_id,target_id,action,reason,revoked_count)
    VALUES (actor,subject,event,CASE WHEN operation='profile' THEN NULL ELSE reason_text END,revoked_count);
  RETURN NEXT;
END
$fn$;

CREATE FUNCTION public.fitpod_admin_reset_delivery(issue uuid,outcome text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $fn$
BEGIN
  IF outcome NOT IN ('accepted','failed') THEN RETURN false; END IF;
  UPDATE public.fitpod_admin_reset SET delivery=outcome WHERE issuance_id=issue AND delivery='unknown' AND completed_at IS NULL;
  RETURN FOUND;
END
$fn$;

CREATE FUNCTION public.fitpod_admin_reset_complete(digest bytea,verifier text)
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

-- Session cleanup may delete old rows. An extant revoked row cannot be revived
-- or moved to another principal by session repository writes.
CREATE FUNCTION public.fitpod_admin_lifecycle_keep_revoked()
RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $fn$
BEGIN
  IF NEW.user_id<>OLD.user_id OR (OLD.revoked_at IS NOT NULL AND NEW.revoked_at IS DISTINCT FROM OLD.revoked_at) THEN
    RAISE EXCEPTION 'Session identity and revocation are immutable' USING ERRCODE='42501';
  END IF;
  RETURN NEW;
END
$fn$;
CREATE TRIGGER fitpod_admin_lifecycle_keep_revoked BEFORE UPDATE OF user_id,revoked_at ON public.staff_sessions
  FOR EACH ROW EXECUTE FUNCTION public.fitpod_admin_lifecycle_keep_revoked();
CREATE TRIGGER fitpod_admin_lifecycle_keep_revoked BEFORE UPDATE OF user_id,revoked_at ON public.staff_portal_sessions
  FOR EACH ROW EXECUTE FUNCTION public.fitpod_admin_lifecycle_keep_revoked();

CREATE VIEW public.fitpod_admin_reset_status_read WITH (security_barrier=true) AS
  SELECT user_id,CASE WHEN expires_at<=statement_timestamp() THEN 'EXPIRED' ELSE 'PENDING' END AS status,delivery
  FROM public.fitpod_admin_reset WHERE completed_at IS NULL;
CREATE VIEW public.fitpod_admin_lifecycle_audit_read WITH (security_barrier=true) AS
  SELECT actor_id,target_id,action,occurred_at,correlation_id,reason,revoked_count FROM public.fitpod_admin_lifecycle_audit;
REVOKE ALL ON public.fitpod_admin_reset_status_read,public.fitpod_admin_lifecycle_audit_read FROM PUBLIC;
GRANT SELECT ON public.fitpod_admin_reset_status_read,public.fitpod_admin_lifecycle_audit_read TO fitpod_shared_runtime;

REVOKE ALL ON FUNCTION public.fitpod_admin_lifecycle_retire(uuid),public.fitpod_admin_lifecycle_keep_revoked(),
  public.fitpod_admin_lifecycle_apply(uuid,uuid,uuid,jsonb,bytea),public.fitpod_admin_reset_delivery(uuid,text),
  public.fitpod_admin_reset_complete(bytea,text) FROM PUBLIC,fitpod_shared_runtime,fitpod_staff_app;
GRANT EXECUTE ON FUNCTION public.fitpod_admin_lifecycle_apply(uuid,uuid,uuid,jsonb,bytea),
  public.fitpod_admin_reset_delivery(uuid,text),public.fitpod_admin_reset_complete(bytea,text) TO fitpod_admin_setup_runtime;
-- The lifecycle writer must receive proof of a verifier checked by the separate
-- authentication/read pool. It can no longer obtain that verifier itself.
REVOKE EXECUTE ON FUNCTION public.fitpod_admin_setup_actor(uuid,uuid) FROM fitpod_admin_setup_runtime RESTRICT;
COMMIT;

