-- One-time qualification proposal. Requires separate execution approval and
-- a fresh verified recovery point. Run as the direct qualification owner.
BEGIN;
SET LOCAL lock_timeout = '4s';
SET LOCAL statement_timeout = '15s';
SET LOCAL search_path = pg_catalog, pg_temp;

DO $retirement$
DECLARE
  subject constant uuid := '863fe7a7-a474-42cc-b2b3-d0f4a12c198d';
  authorizer constant uuid := 'dfbeadb4-035c-4c70-906b-9292a38e460e';
  bootstrap constant uuid := 'a9c22572-1757-433c-b085-c230d3376e01';
  prior_binding uuid;
  affected integer;
  event_id uuid := gen_random_uuid();
  supers integer;
  systems integer;
BEGIN
  IF current_database() <> 'fitpod_db'
     OR current_setting('neon.branch_id', true) IS DISTINCT FROM 'br-late-frost-aowmpi1h'
     OR current_user <> 'neondb_owner' OR session_user <> 'neondb_owner'
     OR current_setting('session_replication_role') <> 'origin' THEN
    RAISE EXCEPTION 'Wrong qualification database or execution context';
  END IF;

  PERFORM pg_advisory_xact_lock(46190, 1);
  LOCK TABLE public.roles, public.permissions, public.role_permissions IN SHARE MODE;

  IF NOT public.fitpod_admin_writer_isolated()
     OR public.fitpod_admin_approval_eligible(subject) <> 1
     OR NOT EXISTS (
       SELECT FROM pg_trigger WHERE tgrelid = 'public.users'::regclass
         AND tgname = 'fitpod_retire_admin_access' AND tgenabled IN ('O','A')
         AND tgfoid = 'public.fitpod_retire_admin_access()'::regprocedure
     )
     OR NOT EXISTS (
       SELECT FROM pg_trigger WHERE tgrelid = 'public.users'::regclass
         AND tgname = 'fitpod_guard_super_admin' AND tgenabled IN ('O','A')
         AND tgfoid = 'public.fitpod_guard_super_admin()'::regprocedure
     ) THEN
    RAISE EXCEPTION 'Unexpected protected infrastructure or approval eligibility';
  END IF;

  PERFORM 1 FROM public.users u JOIN public.staff_profiles sp ON sp.user_id = u.id
    WHERE u.id = authorizer AND u.email = 'admin@fitpod.lk' AND sp.employee_code = 'ADM-001'
      AND EXISTS (SELECT FROM public.fitpod_eligible_super_admins e WHERE e.id = u.id)
      AND EXISTS (SELECT FROM public.role_permissions rp JOIN public.permissions p ON p.id = rp.permission_id
        WHERE rp.role_id = sp.role_id AND p.code = 'admin.security.manage'
          AND p.is_active AND NOT p.is_operationally_assignable)
    FOR SHARE OF u,sp;
  IF NOT FOUND THEN RAISE EXCEPTION 'Original eligible Super Admin not confirmed'; END IF;

  PERFORM 1 FROM public.users u JOIN public.staff_profiles sp ON sp.user_id = u.id
    JOIN public.roles r ON r.id = sp.role_id
    JOIN public.staff_roles sr ON sr.staff_profile_id = sp.id AND sr.role_id = r.id
    WHERE u.email = 'systemadmin@fitpod.lk' AND sp.employee_code = 'SYS-001'
      AND u.user_type = 'STAFF' AND u.account_status = 'ACTIVE' AND u.deleted_at IS NULL
      AND r.code = 'SYSTEM_ADMIN' AND r.name = r.code AND r.is_active AND r.is_system
    FOR SHARE OF u,sp;
  IF NOT FOUND THEN RAISE EXCEPTION 'Original System Admin not confirmed'; END IF;

  SELECT count(*) FILTER (WHERE r.code='SUPER_ADMIN'),
         count(*) FILTER (WHERE r.code='SYSTEM_ADMIN')
    INTO supers, systems
    FROM public.roles r JOIN public.role_permissions rp ON rp.role_id = r.id
    JOIN public.permissions p ON p.id = rp.permission_id
    WHERE r.code IN ('SUPER_ADMIN','SYSTEM_ADMIN') AND r.name=r.code AND r.is_active AND r.is_system
      AND p.module='admin' AND p.is_active AND NOT p.is_operationally_assignable;
  IF supers <> 56 OR systems <> 11 THEN RAISE EXCEPTION 'Unexpected protected grant counts'; END IF;

  SELECT sp.admin_auth_version INTO STRICT prior_binding
    FROM public.users u JOIN public.staff_profiles sp ON sp.user_id = u.id
    JOIN public.roles r ON r.id = sp.role_id
    JOIN public.staff_roles sr ON sr.staff_profile_id = sp.id AND sr.role_id = r.id
    WHERE u.id = subject AND u.email = 'phase0464-approver@fitpod.invalid'
      AND sp.employee_code = 'Q0464-APR-001' AND sr.assigned_by = authorizer
      AND u.user_type = 'STAFF' AND u.account_status = 'ACTIVE' AND u.deleted_at IS NULL
      AND r.code = 'SUPER_ADMIN' AND r.name = r.code AND r.is_active AND r.is_system
      AND EXISTS (SELECT FROM public.staff_management_audit a WHERE a.correlation_id = bootstrap
        AND a.target_id = subject AND a.actor_id = authorizer AND a.action = 'admin.operator_bootstrap')
    FOR UPDATE OF u,sp,sr;
  IF prior_binding IS NULL
     OR EXISTS (SELECT FROM public.fitpod_admin_approval
       WHERE state = 'pending' AND expires_at > clock_timestamp()
         AND subject IN (target_id,requester_id)) THEN
    RAISE EXCEPTION 'Unexpected target session binding or pending approvals';
  END IF;

  UPDATE public.users
    SET account_status = 'SUSPENDED',
        updated_at = greatest(clock_timestamp(), updated_at + interval '1 microsecond')
    WHERE id = subject AND email = 'phase0464-approver@fitpod.invalid'
      AND user_type = 'STAFF' AND account_status = 'ACTIVE' AND deleted_at IS NULL;
  GET DIAGNOSTICS affected = ROW_COUNT;

  IF affected <> 1 OR NOT EXISTS (
       SELECT FROM public.users u JOIN public.staff_profiles sp ON sp.user_id=u.id
       WHERE u.id=subject AND u.account_status='SUSPENDED'
         AND sp.admin_auth_version IS NOT NULL AND sp.admin_auth_version <> prior_binding
     )
     OR EXISTS (SELECT FROM public.staff_sessions WHERE user_id=subject AND revoked_at IS NULL)
     OR EXISTS (SELECT FROM public.staff_portal_sessions WHERE user_id=subject AND revoked_at IS NULL)
     OR NOT EXISTS (SELECT FROM public.fitpod_eligible_super_admins WHERE id=authorizer) THEN
    RAISE EXCEPTION 'Retirement postconditions failed';
  END IF;

  INSERT INTO public.staff_management_audit
    (actor_id,target_id,action,before_values,after_values,correlation_id)
  VALUES (authorizer,subject,'admin.operator_retirement',
    jsonb_build_object('status','ACTIVE','role','SUPER_ADMIN'),
    jsonb_build_object('status','SUSPENDED','role','SUPER_ADMIN',
      'purpose','Phase 04.6.4 disposable approver retirement',
      'provenance','one_time_operator_retirement','databaseOperator',session_user,
      'authorization','explicit retirement approval by the original Super Admin',
      'bootstrapCorrelationId',bootstrap,'browserTabSessionsRemaining',0,'legacySessionsRemaining',0),
    event_id);
  RAISE NOTICE 'Retirement audit correlation: %', event_id;
END
$retirement$;
COMMIT;
