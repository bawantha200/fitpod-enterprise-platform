-- Reviewed separately from the original 80-series Admin cutover.
-- Owner-only schema migration. No password, account or role records are changed.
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
  IF to_regprocedure('public.fitpod_admin_change_own_password(uuid,uuid,uuid,text)') IS NOT NULL
    OR to_regclass('public.fitpod_admin_lifecycle_audit') IS NULL
    OR to_regclass('public.fitpod_admin_lifecycle_audit_read') IS NULL
    OR to_regclass('public.fitpod_admin_setup_proof') IS NULL
    OR to_regprocedure('public.fitpod_admin_setup_authorize(uuid,uuid,text,jsonb)') IS NULL
    OR to_regprocedure('public.fitpod_admin_setup_actor(uuid,uuid)') IS NULL
    OR to_regprocedure('public.fitpod_admin_approval_change(uuid,uuid,uuid,jsonb,bytea)') IS NULL
    OR NOT EXISTS (SELECT FROM public.fitpod_eligible_super_admins)
    OR NOT EXISTS (SELECT FROM pg_trigger WHERE tgrelid='public.users'::regclass
      AND tgname='fitpod_retire_admin_access' AND tgfoid='public.fitpod_retire_admin_access()'::regprocedure
      AND tgenabled IN ('O','A'))
    OR NOT EXISTS (SELECT FROM pg_trigger WHERE tgrelid='public.users'::regclass
      AND tgname='fitpod_guard_super_admin' AND tgfoid='public.fitpod_guard_super_admin()'::regprocedure
      AND tgenabled IN ('O','A'))
    OR NOT EXISTS (SELECT FROM pg_trigger WHERE tgrelid='public.users'::regclass
      AND tgname='fitpod_admin_setup_guard' AND tgfoid='public.fitpod_admin_setup_guard_writes()'::regprocedure
      AND tgenabled IN ('O','A'))
    OR NOT EXISTS (SELECT FROM pg_constraint WHERE conrelid='public.fitpod_admin_lifecycle_audit'::regclass
      AND conname='fitpod_admin_lifecycle_audit_action_check' AND contype='c' AND convalidated)
    OR NOT has_function_privilege('fitpod_admin_setup_runtime','public.fitpod_admin_setup_authorize(uuid,uuid,text,jsonb)','EXECUTE')
    OR has_function_privilege('fitpod_admin_setup_runtime','public.fitpod_admin_setup_actor(uuid,uuid)','EXECUTE')
    OR has_function_privilege('fitpod_admin_setup_runtime','public.fitpod_change_admin_role(uuid,uuid,text,text)','EXECUTE')
    OR has_function_privilege('fitpod_shared_runtime','public.fitpod_change_admin_role(uuid,uuid,text,text)','EXECUTE')
    OR has_function_privilege('fitpod_staff_app','public.fitpod_change_admin_role(uuid,uuid,text,text)','EXECUTE') THEN
    RAISE EXCEPTION 'Protected self-password prerequisites not satisfied';
  END IF;
END
$guard$;

ALTER TABLE public.fitpod_admin_lifecycle_audit
  DROP CONSTRAINT fitpod_admin_lifecycle_audit_action_check,
  ADD CONSTRAINT fitpod_admin_lifecycle_audit_action_check CHECK (action IN (
    'admin.profile_updated','admin.suspended','admin.reactivated','admin.reset_issued',
    'admin.reset_reissued','admin.reset_completed','admin.sessions_revoked','admin.password_changed'));

CREATE FUNCTION public.fitpod_admin_change_own_password(actor uuid,sid uuid,proof uuid,replacement_verifier text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $fn$
DECLARE intent jsonb;
BEGIN
  IF actor IS NULL OR sid IS NULL OR proof IS NULL OR replacement_verifier IS NULL
    OR replacement_verifier !~ '^[$]2[aby][$]10[$][./A-Za-z0-9]{53}$' THEN
    RETURN false;
  END IF;
  -- Serialize against other protected administrator operations. Identity
  -- locks precede session locks, the same order used by login/refresh.
  PERFORM pg_advisory_xact_lock(46190,1);
  PERFORM 1 FROM public.users u JOIN public.staff_profiles sp ON sp.user_id=u.id
    WHERE u.id=actor FOR UPDATE OF u,sp;
  IF NOT FOUND THEN RETURN false; END IF;
  intent := jsonb_build_object('operation','change-own-password','verifierDigest',
    encode(sha256(convert_to(replacement_verifier,'UTF8')),'hex'));
  -- Revalidate a live eligible SUPER_ADMIN session, security permission,
  -- current auth version, single-use proof and the exact replacement hash.
  DELETE FROM public.fitpod_admin_setup_proof p USING public.fitpod_admin_setup_actor(actor,sid) a
    WHERE p.id=proof AND p.actor_id=actor AND p.session_id=sid AND p.auth_version=a.auth_version
      AND p.intent_digest=sha256(convert_to(intent::text,'UTF8'))
      AND p.expires_at>clock_timestamp() AND a.verifier<>replacement_verifier;
  IF NOT FOUND THEN RETURN false; END IF;
  UPDATE public.users u SET password_hash=replacement_verifier,
    updated_at=greatest(clock_timestamp(),u.updated_at+interval '1 microsecond')
    WHERE u.id=actor AND u.user_type='STAFF' AND u.account_status='ACTIVE' AND u.deleted_at IS NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'Administrator credential state changed' USING ERRCODE='P0004'; END IF;
  -- fitpod_retire_admin_access atomically rotates admin_auth_version and
  -- revokes both persistent and legacy session families. The protected
  -- Super Admin guard also runs; a failure rolls back the entire change.
  INSERT INTO public.fitpod_admin_lifecycle_audit(actor_id,target_id,action)
    VALUES (actor,actor,'admin.password_changed');
  RETURN true;
END
$fn$;

REVOKE ALL ON FUNCTION public.fitpod_admin_change_own_password(uuid,uuid,uuid,text)
  FROM PUBLIC,fitpod_shared_runtime,fitpod_staff_app;
GRANT EXECUTE ON FUNCTION public.fitpod_admin_change_own_password(uuid,uuid,uuid,text) TO fitpod_admin_setup_runtime;

-- Preserve the installed helper's other checks (including its login-state
-- predicate). Only extend the exact known signature list. Fail on drift.
DO $allowlist$
DECLARE definition text := pg_get_functiondef('public.fitpod_admin_writer_isolated()'::regprocedure);
DECLARE old_entry text := '''fitpod_admin_approval_change(uuid,uuid,uuid,jsonb,bytea)''';
DECLARE new_entry text := old_entry || ', ' || '''fitpod_admin_change_own_password(uuid,uuid,uuid,text)''';
BEGIN
  IF (length(definition)-length(replace(definition,old_entry,'')))<>length(old_entry)
    OR strpos(definition,'fitpod_admin_change_own_password(')>0 THEN
    RAISE EXCEPTION 'Unexpected Administrator writer allowlist';
  END IF;
  EXECUTE replace(definition,old_entry,new_entry);
END
$allowlist$;

DO $verify$
DECLARE procedure_oid oid := 'public.fitpod_admin_change_own_password(uuid,uuid,uuid,text)'::regprocedure;
BEGIN
  IF NOT EXISTS (SELECT FROM pg_proc p WHERE p.oid=procedure_oid
    AND p.proowner='neondb_owner'::regrole AND p.prosecdef
    AND p.proconfig=ARRAY['search_path=pg_catalog, pg_temp']
    AND has_function_privilege('fitpod_admin_setup_runtime',p.oid,'EXECUTE')
    AND NOT has_function_privilege('fitpod_admin_setup_runtime',p.oid,'EXECUTE WITH GRANT OPTION')
    AND NOT EXISTS (SELECT FROM aclexplode(p.proacl) a WHERE a.grantee NOT IN (p.proowner,'fitpod_admin_setup_runtime'::regrole)))
    OR has_function_privilege('fitpod_shared_runtime',procedure_oid,'EXECUTE')
    OR has_function_privilege('fitpod_staff_app',procedure_oid,'EXECUTE') THEN
    RAISE EXCEPTION 'Unexpected self-password routine privileges';
  END IF;
END
$verify$;
COMMIT;
