BEGIN;
SET LOCAL lock_timeout='4s';
SELECT pg_advisory_xact_lock(46190,1);
DO $guard$
BEGIN
  IF current_database()<>'fitpod_db' OR current_setting('neon.branch_id',true) IS DISTINCT FROM 'br-green-sunset-ao1gag58'
    OR current_user<>'neondb_owner' OR session_user<>'neondb_owner' THEN
    RAISE EXCEPTION 'Wrong production target';
  END IF;
  IF to_regclass('public.fitpod_admin_lifecycle_audit_read') IS NULL
    OR to_regclass('public.fitpod_admin_reset') IS NULL
    OR to_regprocedure('public.fitpod_admin_lifecycle_retire(uuid)') IS NULL
    OR (SELECT count(*) FROM pg_trigger WHERE tgname='fitpod_admin_setup_guard' AND tgenabled IN ('O','A')
      AND tgrelid IN ('public.users'::regclass,'public.staff_profiles'::regclass,'public.staff_roles'::regclass,
        'public.roles'::regclass,'public.permissions'::regclass,'public.role_permissions'::regclass))<>6
    OR (SELECT count(*) FROM pg_trigger WHERE tgname='fitpod_guard_super_admin' AND tgenabled IN ('O','A')
      AND tgrelid IN ('public.users'::regclass,'public.staff_profiles'::regclass,'public.staff_roles'::regclass,
        'public.roles'::regclass,'public.permissions'::regclass,'public.role_permissions'::regclass))<>6
    OR (SELECT count(*) FROM pg_trigger WHERE tgname='fitpod_retire_admin_access' AND tgenabled IN ('O','A')
      AND tgrelid IN ('public.users'::regclass,'public.staff_profiles'::regclass,'public.staff_roles'::regclass))<>3
    OR (SELECT count(*) FROM pg_trigger WHERE tgname='fitpod_admin_lifecycle_keep_revoked' AND tgenabled IN ('O','A')
      AND tgrelid IN ('public.staff_sessions'::regclass,'public.staff_portal_sessions'::regclass))<>2
    OR NOT public.fitpod_admin_writer_isolated()
    OR EXISTS (SELECT FROM pg_default_acl WHERE defaclrole=current_user::regrole
       AND defaclobjtype IN ('r','f') AND defaclnamespace IN (0,'public'::regnamespace::oid))
    OR EXISTS (SELECT FROM unnest(ARRAY['fitpod_shared_runtime','fitpod_staff_app','fitpod_admin_setup_runtime']) AS t(role)
      WHERE has_function_privilege(t.role,'public.fitpod_change_admin_role(uuid,uuid,text,text)','EXECUTE')
        OR has_function_privilege(t.role,'public.fitpod_admin_setup_actor(uuid,uuid)','EXECUTE')) THEN
    RAISE EXCEPTION 'Protected lifecycle prerequisites missing or unexpected legacy grants';
  END IF;
END
$guard$;

CREATE TABLE public.fitpod_admin_approval (
  id uuid PRIMARY KEY,
  target_id uuid NOT NULL,
  target_version timestamptz NOT NULL,
  operation text NOT NULL CHECK (operation IN ('promote','demote','suspend','reactivate','reset','revoke-sessions')),
  reason text NOT NULL CHECK (reason IN ('Access review','Employment change','Operator request','Credential recovery','Suspected exposure')),
  requester_id uuid NOT NULL CHECK (requester_id<>target_id),
  requester_sid uuid NOT NULL,
  requester_auth_version uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  expires_at timestamptz NOT NULL,
  state text NOT NULL CHECK (state IN ('pending','executed','rejected','cancelled','expired','invalidated')),
  decided_at timestamptz,
  decided_by uuid,
  approver_sid uuid,
  approver_auth_version uuid,
  reset_issuance uuid UNIQUE,
  revoked_count integer CHECK (revoked_count>=0),
  CHECK (expires_at<=created_at+interval '24 hours'),
  CHECK ((operation='reset')=(reason IN ('Credential recovery','Suspected exposure'))),
  CHECK ((state='pending')=(decided_at IS NULL)),
  CHECK (state<>'executed' OR (decided_by IS NOT NULL AND approver_sid IS NOT NULL
    AND approver_auth_version IS NOT NULL AND decided_by NOT IN (requester_id,target_id)))
);
CREATE UNIQUE INDEX fitpod_admin_approval_pending_target ON public.fitpod_admin_approval(target_id) WHERE state='pending';
CREATE INDEX fitpod_admin_approval_order ON public.fitpod_admin_approval(created_at DESC,id DESC);
CREATE TABLE public.fitpod_admin_approval_audit (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  approval_id uuid NOT NULL REFERENCES public.fitpod_admin_approval(id),
  actor_id uuid NOT NULL,
  action text NOT NULL CHECK (action IN ('admin.approval_requested','admin.approval_executed','admin.approval_rejected',
    'admin.approval_cancelled','admin.approval_expired','admin.approval_invalidated')),
  occurred_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
REVOKE ALL ON public.fitpod_admin_approval,public.fitpod_admin_approval_audit FROM PUBLIC,
  fitpod_shared_runtime,fitpod_staff_app,fitpod_admin_setup_runtime;

CREATE FUNCTION public.fitpod_admin_approval_eligible(subject uuid)
RETURNS bigint LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $fn$
  SELECT count(*) FROM public.fitpod_eligible_super_admins e
  JOIN public.staff_profiles sp ON sp.user_id=e.id
  WHERE e.id IS DISTINCT FROM subject AND EXISTS (
    SELECT FROM public.role_permissions rp JOIN public.permissions p ON p.id=rp.permission_id
    WHERE rp.role_id=sp.role_id AND p.code='admin.security.manage' AND p.is_active AND NOT p.is_operationally_assignable)
$fn$;

CREATE FUNCTION public.fitpod_admin_approval_target(subject uuid, op text, version timestamptz)
RETURNS boolean LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $fn$
DECLARE status text;
DECLARE verifier text;
BEGIN
  SELECT u.account_status,u.password_hash INTO status,verifier
  FROM public.users u JOIN public.staff_profiles sp ON sp.user_id=u.id
  JOIN public.roles r ON r.id=sp.role_id
  JOIN public.staff_roles sr ON sr.staff_profile_id=sp.id AND sr.role_id=r.id
  WHERE u.id=subject AND u.user_type='STAFF' AND u.deleted_at IS NULL AND u.updated_at=version
    AND r.is_system AND r.is_active AND r.name=r.code
    AND r.code=CASE WHEN op='promote' THEN 'SYSTEM_ADMIN' ELSE 'SUPER_ADMIN' END
  FOR UPDATE OF u,sp, sr FOR SHARE OF r;
  IF NOT FOUND OR EXISTS (SELECT FROM public.fitpod_admin_setup WHERE user_id=subject AND activated_at IS NULL) THEN
    RETURN false;
  END IF;
  IF op='reset' AND status='SUSPENDED' AND verifier='!admin-reset-pending' THEN
    RETURN EXISTS (SELECT FROM public.fitpod_admin_reset WHERE user_id=subject AND completed_at IS NULL
      AND (delivery<>'unknown' OR expires_at<=clock_timestamp()+interval '14 minutes 30 seconds'));
  END IF;
  IF verifier IS NULL OR verifier !~ '^[$]2[aby][$](0[4-9]|[12][0-9]|3[01])[$][./A-Za-z0-9]{53}$'
    OR EXISTS (SELECT FROM public.fitpod_admin_reset WHERE user_id=subject AND completed_at IS NULL) THEN RETURN false; END IF;
  RETURN CASE WHEN op='reactivate' THEN status='SUSPENDED'
    WHEN op='reset' THEN status IN ('ACTIVE','SUSPENDED')
    ELSE status='ACTIVE' AND op IN ('promote','demote','suspend','revoke-sessions') END;
END
$fn$;

CREATE FUNCTION public.fitpod_admin_approval_change(actor uuid,sid uuid,proof uuid,request jsonb,digest bytea)
RETURNS TABLE(request_id uuid,state text,issuance uuid,address text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $fn$
DECLARE intent text := request->>'intent';
DECLARE subject uuid;
DECLARE op text;
DECLARE version timestamptz;
DECLARE current_approval public.fitpod_admin_approval%ROWTYPE;
DECLARE actor_version uuid;
DECLARE requester_version uuid;
DECLARE new_state text;
DECLARE profile uuid;
DECLARE old_role uuid;
DECLARE desired_role uuid;
DECLARE resume text;
DECLARE count_revoked integer;
DECLARE created timestamptz;
BEGIN
  PERFORM pg_advisory_xact_lock(46190,1);
  DELETE FROM public.fitpod_admin_setup_proof p USING public.fitpod_admin_setup_actor(actor,sid) a
    WHERE p.id=proof AND p.actor_id=actor AND p.session_id=sid AND p.auth_version=a.auth_version
      AND p.intent_digest=sha256(convert_to(request::text,'UTF8')) AND p.expires_at>clock_timestamp()
    RETURNING p.auth_version INTO actor_version;
  IF NOT FOUND THEN RAISE EXCEPTION 'Fresh authorization required' USING ERRCODE='42501'; END IF;

  request_id := (request->>'id')::uuid;
  subject := (request->>'target')::uuid;
  op := request->>'operation';
  version := (request->>'version')::timestamptz;
  IF request_id IS NULL OR subject IS NULL OR subject=actor THEN
    RAISE EXCEPTION 'Protected target denied' USING ERRCODE='42501';
  END IF;
  SELECT * INTO current_approval FROM public.fitpod_admin_approval a WHERE a.id=request_id FOR UPDATE;

  IF intent='request' THEN
    IF FOUND THEN
      IF current_approval.requester_id<>actor OR current_approval.target_id<>subject
        OR current_approval.operation IS DISTINCT FROM op OR current_approval.target_version IS DISTINCT FROM version
        OR current_approval.reason IS DISTINCT FROM request->>'reason' THEN
        RAISE EXCEPTION 'Request identifier already used' USING ERRCODE='23505';
      END IF;
      state := CASE WHEN current_approval.state='pending' AND current_approval.expires_at<=clock_timestamp()
        THEN 'expired' ELSE current_approval.state END;
      RETURN NEXT;
      RETURN;
    END IF;
    IF public.fitpod_admin_approval_eligible(subject)<2 THEN
      RAISE EXCEPTION 'Two eligible independent Super Admins are required' USING ERRCODE='P0005';
    END IF;
    IF NOT public.fitpod_admin_approval_target(subject,op,version) THEN
      RAISE EXCEPTION 'Administrator record changed or is ineligible' USING ERRCODE='P0004';
    END IF;
    WITH expired AS (
      UPDATE public.fitpod_admin_approval a SET state='expired',decided_at=clock_timestamp(),decided_by=actor
      WHERE a.target_id=subject AND a.state='pending' AND a.expires_at<=clock_timestamp() RETURNING a.id
    )
    INSERT INTO public.fitpod_admin_approval_audit(approval_id,actor_id,action)
      SELECT id,actor,'admin.approval_expired' FROM expired;
    created := clock_timestamp();
    INSERT INTO public.fitpod_admin_approval(id,target_id,target_version,operation,reason,
      requester_id,requester_sid,requester_auth_version,created_at,expires_at,state)
      VALUES (request_id,subject,version,op,request->>'reason',actor,sid,actor_version,created,created+interval '24 hours','pending');
    INSERT INTO public.fitpod_admin_approval_audit(approval_id,actor_id,action)
      VALUES(request_id,actor,'admin.approval_requested');
    state := 'pending';
    RETURN NEXT;
    RETURN;
  END IF;

  IF NOT FOUND OR current_approval.target_id IS DISTINCT FROM subject OR current_approval.operation IS DISTINCT FROM op
    OR current_approval.target_version IS DISTINCT FROM version OR current_approval.reason IS DISTINCT FROM request->>'reason'
    OR intent IS NULL OR intent NOT IN ('approve','reject','cancel') THEN
    RAISE EXCEPTION 'Approval details changed' USING ERRCODE='P0004';
  END IF;
  IF (intent='cancel') IS DISTINCT FROM (current_approval.requester_id=actor) THEN
    RAISE EXCEPTION 'Independent decision or requester cancellation required' USING ERRCODE='42501';
  END IF;
  IF current_approval.state<>'pending' THEN state := current_approval.state; RETURN NEXT; RETURN; END IF;

  IF current_approval.expires_at<=clock_timestamp() THEN new_state := 'expired';
  ELSIF intent='reject' THEN new_state := 'rejected';
  ELSIF intent='cancel' THEN new_state := 'cancelled';
  ELSE
    SELECT auth_version INTO requester_version
      FROM public.fitpod_admin_setup_actor(current_approval.requester_id,current_approval.requester_sid);
    IF requester_version IS DISTINCT FROM current_approval.requester_auth_version OR
      public.fitpod_admin_approval_eligible(subject)<2 OR NOT public.fitpod_admin_approval_target(subject,op,version) THEN
      new_state := 'invalidated';
    ELSE
      new_state := 'executed';
      IF op IN ('promote','demote') THEN
        SELECT sp.id,sp.role_id INTO STRICT profile,old_role FROM public.staff_profiles sp WHERE sp.user_id=subject;
        SELECT r.id INTO STRICT desired_role FROM public.roles r
          WHERE r.is_active AND r.is_system AND r.name=r.code
            AND r.code=CASE WHEN op='promote' THEN 'SUPER_ADMIN' ELSE 'SYSTEM_ADMIN' END FOR SHARE;
        INSERT INTO public.staff_roles(staff_profile_id,role_id,assigned_by) VALUES (profile,desired_role,actor);
        UPDATE public.staff_profiles SET role_id=desired_role WHERE id=profile;
        DELETE FROM public.staff_roles WHERE staff_profile_id=profile AND role_id=old_role;
      ELSIF op='suspend' THEN UPDATE public.users SET account_status='SUSPENDED' WHERE id=subject;
      ELSIF op='reactivate' THEN UPDATE public.users SET account_status='ACTIVE' WHERE id=subject;
      ELSIF op='revoke-sessions' THEN count_revoked := public.fitpod_admin_lifecycle_retire(subject);
      ELSIF op='reset' THEN
        IF digest IS NULL OR octet_length(digest)<>32 THEN
          RAISE EXCEPTION 'Verified reset delivery required' USING ERRCODE='22023';
        END IF;
        SELECT coalesce((SELECT c.resume_status FROM public.fitpod_admin_reset c
          WHERE c.user_id=subject AND c.completed_at IS NULL),u.account_status::text),u.email
          INTO resume,address FROM public.users u WHERE u.id=subject;
        UPDATE public.users SET account_status='SUSPENDED',password_hash='!admin-reset-pending' WHERE id=subject;
        INSERT INTO public.fitpod_admin_reset AS c(user_id,token_digest,expires_at,resume_status,delivery)
          VALUES (subject,digest,clock_timestamp()+interval '15 minutes',resume,'unknown')
          ON CONFLICT(user_id) DO UPDATE SET issuance_id=gen_random_uuid(),token_digest=EXCLUDED.token_digest,
            expires_at=EXCLUDED.expires_at,resume_status=EXCLUDED.resume_status,delivery='unknown',completed_at=NULL
          RETURNING c.issuance_id INTO issuance;
      END IF;
      UPDATE public.users SET updated_at=greatest(clock_timestamp(),updated_at+interval '1 microsecond') WHERE id=subject;
    END IF;
  END IF;

  UPDATE public.fitpod_admin_approval a SET state=new_state,decided_at=clock_timestamp(),decided_by=actor,
    approver_sid=CASE WHEN new_state='executed' THEN sid END,
    approver_auth_version=CASE WHEN new_state='executed' THEN actor_version END,
    reset_issuance=issuance,revoked_count=count_revoked WHERE a.id=request_id;
  INSERT INTO public.fitpod_admin_approval_audit(approval_id,actor_id,action)
    VALUES(request_id,actor,'admin.approval_'||new_state);
  state := new_state;
  RETURN NEXT;
END
$fn$;

CREATE VIEW public.fitpod_admin_approval_read WITH (security_barrier=true) AS
  SELECT a.id,a.target_id,a.target_version,a.operation,a.reason,a.requester_id,a.created_at,a.expires_at,
    CASE WHEN a.state='pending' AND a.expires_at<=statement_timestamp() THEN 'expired' ELSE a.state END AS state,
    a.decided_at,a.decided_by,a.revoked_count,r.delivery
  FROM public.fitpod_admin_approval a LEFT JOIN public.fitpod_admin_reset r ON r.issuance_id=a.reset_issuance;
CREATE VIEW public.fitpod_admin_approval_audit_read WITH (security_barrier=true) AS
  SELECT e.actor_id,a.target_id,e.action,e.occurred_at,e.id AS correlation_id,a.reason,
    CASE WHEN e.action='admin.approval_executed' THEN a.revoked_count END AS revoked_count,a.id AS approval_id,a.operation
  FROM public.fitpod_admin_approval_audit e JOIN public.fitpod_admin_approval a ON a.id=e.approval_id;
REVOKE ALL ON public.fitpod_admin_approval_read,public.fitpod_admin_approval_audit_read FROM PUBLIC;
GRANT SELECT ON public.fitpod_admin_approval_read,public.fitpod_admin_approval_audit_read TO fitpod_shared_runtime;
REVOKE ALL ON FUNCTION public.fitpod_admin_approval_target(uuid,text,timestamptz),
  public.fitpod_admin_approval_eligible(uuid),public.fitpod_admin_approval_change(uuid,uuid,uuid,jsonb,bytea)
  FROM PUBLIC,fitpod_shared_runtime,fitpod_staff_app,fitpod_admin_setup_runtime;
GRANT EXECUTE ON FUNCTION public.fitpod_admin_approval_eligible(uuid) TO fitpod_shared_runtime;
GRANT EXECUTE ON FUNCTION public.fitpod_admin_approval_change(uuid,uuid,uuid,jsonb,bytea) TO fitpod_admin_setup_runtime;
CREATE OR REPLACE FUNCTION public.fitpod_admin_reset_complete(digest bytea,verifier text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $fn$
DECLARE subject uuid;
DECLARE resume text;
DECLARE completed_issuance uuid;
BEGIN
  IF verifier IS NULL OR verifier !~ '^[$]2[aby][$]10[$][./A-Za-z0-9]{53}$' THEN RETURN false; END IF;
  PERFORM pg_advisory_xact_lock(46190,1);
  UPDATE public.fitpod_admin_reset c SET completed_at=clock_timestamp(),token_digest=NULL
    WHERE c.token_digest=digest AND c.expires_at>clock_timestamp() AND c.delivery='accepted' AND c.completed_at IS NULL
    RETURNING c.user_id,c.resume_status,c.issuance_id INTO subject,resume,completed_issuance;
  IF NOT FOUND THEN RETURN false; END IF;
  -- The current account column uses the same text statuses as Phase 04.3.
  UPDATE public.users u SET password_hash=verifier,
    account_status=CASE WHEN resume='ACTIVE' THEN 'ACTIVE' ELSE 'SUSPENDED' END,
    updated_at=greatest(clock_timestamp(),u.updated_at+interval '1 microsecond')
    WHERE u.id=subject AND u.user_type='STAFF' AND u.deleted_at IS NULL AND u.account_status='SUSPENDED'
      AND u.password_hash='!admin-reset-pending' AND EXISTS (
        SELECT FROM public.staff_profiles sp JOIN public.roles r ON r.id=sp.role_id
        JOIN public.staff_roles sr ON sr.staff_profile_id=sp.id AND sr.role_id=r.id
        WHERE sp.user_id=u.id AND r.name=r.code AND r.is_system AND r.is_active
          AND (r.code='SYSTEM_ADMIN' OR (r.code='SUPER_ADMIN' AND EXISTS (
            SELECT FROM public.fitpod_admin_approval a WHERE a.target_id=subject AND a.state='executed'
              AND a.operation='reset' AND a.reset_issuance=completed_issuance)))
          AND (SELECT count(*) FROM public.role_permissions rp JOIN public.permissions p ON p.id=rp.permission_id
            WHERE rp.role_id=r.id AND p.module='admin' AND p.is_active AND NOT p.is_operationally_assignable)
            =CASE WHEN r.code='SUPER_ADMIN' THEN 56 ELSE 11 END
      );
  IF NOT FOUND THEN RAISE EXCEPTION 'Reset account changed' USING ERRCODE='23514'; END IF;
  INSERT INTO public.fitpod_admin_lifecycle_audit(actor_id,target_id,action) VALUES (subject,subject,'admin.reset_completed');
  RETURN true;
END
$fn$;
COMMIT;


