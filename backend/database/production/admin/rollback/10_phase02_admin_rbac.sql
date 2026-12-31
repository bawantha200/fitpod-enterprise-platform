BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';
SELECT pg_advisory_xact_lock(46190, 1);
LOCK TABLE public.roles, public.permissions, public.role_permissions, public.users,
  public.staff_profiles, public.staff_roles, public.staff_sessions, public.staff_portal_sessions,
  public.staff_management_admin_guard
  IN SHARE ROW EXCLUSIVE MODE;

-- Legacy stateless JWTs have no persistent family to revoke. Do not reopen
-- legacy access until the full 900-second maximum lifetime has elapsed.
DO $$
BEGIN
  IF NOT EXISTS (SELECT FROM public.staff_management_admin_guard
    WHERE singleton AND isfinite(admin_cutover_at)
      AND admin_cutover_at <= clock_timestamp() - interval '15 minutes') THEN
    RAISE EXCEPTION 'Admin rollback requires 15 minutes since verified cutover' USING ERRCODE='23514';
  END IF;
END $$;

-- Only undo an intact cutover. Preserve audit records and revoked session history.
CREATE TEMP TABLE admin_restore ON COMMIT DROP AS
SELECT DISTINCT ON (target_id) target_id AS user_id, before_values, after_values, id AS audit_id
FROM public.staff_management_audit WHERE action='admin.phase02.cutover'
  AND id > coalesce((SELECT max(id) FROM public.staff_management_audit WHERE action='admin.phase02.rollback'),0)
ORDER BY target_id,id DESC;
DO $$
BEGIN
  IF NOT EXISTS (SELECT FROM admin_restore)
    OR EXISTS (SELECT FROM public.staff_management_audit WHERE action='admin.role_changed'
      AND id>(SELECT min(audit_id) FROM admin_restore))
    OR EXISTS (SELECT FROM admin_restore a WHERE NOT EXISTS (
      SELECT FROM public.users u JOIN public.staff_profiles sp ON sp.user_id=u.id
      JOIN public.roles r ON r.id=sp.role_id JOIN public.staff_roles sr
        ON sr.staff_profile_id=sp.id AND sr.role_id=r.id
      WHERE u.id=a.user_id AND sp.id=(a.before_values->>'profile')::uuid
        AND u.user_type='STAFF' AND u.account_status='ACTIVE' AND u.deleted_at IS NULL
        AND r.code=a.after_values->>'role' AND r.code IN ('SUPER_ADMIN','SYSTEM_ADMIN')
    )) OR EXISTS (SELECT FROM public.staff_roles sr JOIN public.roles r ON r.id=sr.role_id
      WHERE r.code IN ('SUPER_ADMIN','SYSTEM_ADMIN') AND NOT EXISTS (
        SELECT FROM admin_restore a WHERE sr.staff_profile_id=(a.before_values->>'profile')::uuid
          AND r.code=a.after_values->>'role'))
    OR EXISTS (SELECT FROM public.staff_profiles sp JOIN public.roles r ON r.id=sp.role_id
      WHERE r.code IN ('SUPER_ADMIN','SYSTEM_ADMIN') AND NOT EXISTS (
        SELECT FROM admin_restore a WHERE sp.user_id=a.user_id)) THEN
    RAISE EXCEPTION 'Protected accounts changed since cutover. Manual reconciliation is required';
  END IF;
END $$;

-- Retire both tab-v1 and browser-v1 families before restoring legacy access.
UPDATE public.staff_sessions SET revoked_at=greatest(last_activity_at,clock_timestamp()),revocation_reason='role_changed'
WHERE portal='admin' AND revoked_at IS NULL;

DROP FUNCTION public.fitpod_change_admin_role(uuid,uuid,text,text);
DROP TRIGGER fitpod_guard_super_admin ON public.users;
DROP TRIGGER fitpod_retire_admin_access ON public.users;
DROP TRIGGER fitpod_guard_super_admin ON public.staff_profiles;
DROP TRIGGER fitpod_retire_admin_access ON public.staff_profiles;
DROP TRIGGER fitpod_guard_super_admin ON public.staff_roles;
DROP TRIGGER fitpod_retire_admin_access ON public.staff_roles;
DROP TRIGGER fitpod_guard_super_admin ON public.roles;
DROP TRIGGER fitpod_guard_super_admin ON public.permissions;
DROP TRIGGER fitpod_guard_super_admin ON public.role_permissions;
DROP FUNCTION public.fitpod_retire_admin_access();
DROP FUNCTION public.fitpod_guard_super_admin();

DO $$
BEGIN
  IF to_regprocedure('public.fitpod_staff_login_credential(text)') IS NOT NULL THEN
CREATE OR REPLACE FUNCTION public.fitpod_staff_login_credential(email_input text)
RETURNS TABLE(id uuid,password_hash text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $fn$
  SELECT u.id,u.password_hash FROM public.users u JOIN public.staff_profiles p ON p.user_id=u.id
  WHERE lower(btrim(u.email))=email_input AND u.user_type='STAFF'
    AND u.account_status='ACTIVE' AND u.deleted_at IS NULL
    AND NOT EXISTS (SELECT FROM public.roles r WHERE r.id=p.role_id AND r.code='ADMIN')
  LIMIT 2
$fn$;
CREATE OR REPLACE FUNCTION public.fitpod_staff_credential_matches(subject_id uuid, expected_hash text)
RETURNS boolean LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $fn$
  SELECT EXISTS (
    SELECT FROM public.users u JOIN public.staff_profiles p ON p.user_id=u.id
    WHERE u.id=subject_id AND u.user_type='STAFF'
      AND u.password_hash=coalesce(expected_hash,'!staff-setup-pending')
      AND NOT EXISTS (SELECT FROM public.roles r WHERE r.id=p.role_id AND r.code='ADMIN'))
$fn$;
  END IF;
END $$;
DO $$
BEGIN
  IF to_regprocedure('public.staff_management_eligible_admin(uuid)') IS NOT NULL THEN
CREATE OR REPLACE FUNCTION public.staff_management_guard_anchor() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $fn$
DECLARE subject uuid;
BEGIN
  IF TG_TABLE_NAME = 'users' THEN
    IF OLD.user_type='STAFF' AND OLD.account_status='ACTIVE' AND OLD.deleted_at IS NULL THEN
      IF TG_OP='DELETE' OR ROW(NEW.user_type,NEW.account_status,NEW.deleted_at)
        IS DISTINCT FROM ROW(OLD.user_type,OLD.account_status,OLD.deleted_at) THEN
        SELECT OLD.id INTO subject FROM public.staff_profiles p JOIN public.roles r ON r.id=p.role_id
          WHERE p.user_id=OLD.id AND r.code='ADMIN';
      END IF;
    END IF;
  ELSIF TG_TABLE_NAME='staff_profiles' THEN
    IF TG_OP='DELETE' OR ROW(NEW.user_id,NEW.role_id) IS DISTINCT FROM ROW(OLD.user_id,OLD.role_id) THEN
      SELECT OLD.user_id INTO subject FROM public.roles r JOIN public.users u ON u.id=OLD.user_id
        WHERE r.id=OLD.role_id AND r.code='ADMIN' AND u.user_type='STAFF'
          AND u.account_status='ACTIVE' AND u.deleted_at IS NULL;
    END IF;
  ELSIF OLD.code='ADMIN' THEN
    IF TG_OP='DELETE' OR ROW(NEW.code,NEW.name,NEW.is_active,NEW.is_system)
      IS DISTINCT FROM ROW(OLD.code,OLD.name,OLD.is_active,OLD.is_system) THEN
      RAISE EXCEPTION 'The legacy ADMIN role is protected' USING ERRCODE='23514';
    END IF;
  END IF;
  IF subject IS NOT NULL THEN
    UPDATE public.staff_management_admin_guard SET generation=generation+1 WHERE singleton;
    IF NOT FOUND OR NOT public.staff_management_eligible_admin(subject) THEN
      RAISE EXCEPTION 'At least one eligible Admin is required' USING ERRCODE='23514';
    END IF;
  END IF;
  IF TG_OP='DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END $fn$;
CREATE OR REPLACE FUNCTION public.staff_management_eligible_admin(excluded uuid DEFAULT NULL) RETURNS boolean
LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $fn$
  SELECT EXISTS (
    SELECT FROM public.users u JOIN public.staff_profiles p ON p.user_id=u.id
    JOIN public.roles r ON r.id=p.role_id
    WHERE (excluded IS NULL OR u.id <> excluded) AND u.user_type='STAFF'
      AND u.account_status='ACTIVE' AND u.deleted_at IS NULL
      AND r.name='ADMIN' AND r.code='ADMIN' AND r.is_active AND r.is_system)
$fn$;
  ELSE
CREATE OR REPLACE FUNCTION public.staff_management_eligible_admin() RETURNS boolean
LANGUAGE sql VOLATILE SET search_path = pg_catalog, public AS $fn$
  SELECT EXISTS (
    SELECT FROM public.users u JOIN public.staff_profiles p ON p.user_id=u.id
    JOIN public.roles r ON r.id=p.role_id
    WHERE u.user_type='STAFF' AND u.account_status='ACTIVE' AND u.deleted_at IS NULL
      AND r.name='ADMIN' AND r.code='ADMIN' AND r.is_active AND r.is_system)
$fn$;
  END IF;
END $$;
DROP VIEW public.fitpod_eligible_super_admins;

INSERT INTO public.staff_roles (staff_profile_id,role_id,assigned_by,assigned_at)
SELECT (a.before_values->>'profile')::uuid,r.id,(a.before_values->>'assigned_by')::uuid,
  (a.before_values->>'assigned_at')::timestamptz
FROM admin_restore a CROSS JOIN public.roles r WHERE r.code='ADMIN';
UPDATE public.staff_profiles sp SET role_id=r.id
FROM admin_restore a CROSS JOIN public.roles r WHERE sp.user_id=a.user_id AND r.code='ADMIN';
DELETE FROM public.staff_roles sr USING public.roles r
WHERE r.code IN ('SUPER_ADMIN','SYSTEM_ADMIN') AND sr.role_id=r.id;
DELETE FROM public.role_permissions rp USING public.roles r
WHERE r.code IN ('SUPER_ADMIN','SYSTEM_ADMIN') AND rp.role_id=r.id;
DELETE FROM public.roles WHERE code IN ('SUPER_ADMIN','SYSTEM_ADMIN');
DELETE FROM public.permissions p WHERE p.code LIKE 'admin.%' AND p.code IN (
  SELECT jsonb_array_elements_text(after_values->'new_permissions') FROM admin_restore)
  AND NOT EXISTS (SELECT FROM public.role_permissions rp WHERE rp.permission_id=p.id);
ALTER TABLE public.staff_profiles DROP COLUMN admin_auth_version;
ALTER TABLE public.roles DROP CONSTRAINT roles_protected_admin_check, DROP CONSTRAINT roles_legacy_names_check,
  ADD CONSTRAINT roles_legacy_names_check CHECK (
    (name IN ('ADMIN','CAFE_STAFF') OR code IN ('ADMIN','CAFE_STAFF')) IS FALSE OR name=code);
ALTER TABLE public.staff_sessions DROP CONSTRAINT staff_sessions_admin_scope_check,
  ADD CONSTRAINT staff_sessions_admin_scope_check CHECK (portal='admin' AND
    (role_at_issue='ADMIN' OR (revoked_at IS NOT NULL AND role_at_issue IN ('SUPER_ADMIN','SYSTEM_ADMIN'))));
INSERT INTO public.staff_management_audit (actor_id,target_id,action,before_values,after_values,correlation_id)
SELECT user_id,user_id,'admin.phase02.rollback',after_values,jsonb_build_object('role','ADMIN'),gen_random_uuid()
FROM admin_restore;
ALTER TABLE public.staff_management_admin_guard DROP COLUMN admin_cutover_at;
COMMIT;
