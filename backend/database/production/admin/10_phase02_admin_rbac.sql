BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';
SELECT pg_advisory_xact_lock(46190, 1);
LOCK TABLE public.roles, public.permissions, public.role_permissions, public.users,
  public.staff_profiles, public.staff_roles, public.staff_sessions, public.staff_portal_sessions
  IN SHARE ROW EXCLUSIVE MODE;

-- A single trusted connection must explicitly select eligible legacy accounts.
CREATE TEMP TABLE admin_selection (user_id uuid PRIMARY KEY, role_code text NOT NULL) ON COMMIT DROP;
INSERT INTO admin_selection
SELECT unnest(current_setting('fitpod.admin_super_ids')::uuid[]), 'SUPER_ADMIN'
UNION ALL
SELECT unnest(coalesce(nullif(current_setting('fitpod.admin_system_ids', true), ''), '{}')::uuid[]), 'SYSTEM_ADMIN';

DO $$
BEGIN
  IF NOT EXISTS (SELECT FROM admin_selection WHERE role_code = 'SUPER_ADMIN')
    OR EXISTS (SELECT FROM public.roles WHERE code IN ('SUPER_ADMIN','SYSTEM_ADMIN')
      OR name IN ('SUPER_ADMIN','SYSTEM_ADMIN'))
    OR EXISTS (SELECT FROM admin_selection a WHERE NOT EXISTS (
      SELECT FROM public.users u JOIN public.staff_profiles sp ON sp.user_id=u.id
      JOIN public.roles r ON r.id=sp.role_id
      JOIN public.staff_roles sr ON sr.staff_profile_id=sp.id AND sr.role_id=r.id
      WHERE u.id=a.user_id AND u.user_type='STAFF' AND u.account_status='ACTIVE'
        AND u.deleted_at IS NULL AND r.code='ADMIN' AND r.name='ADMIN' AND r.is_system AND r.is_active
        AND u.password_hash ~ '^[$]2[aby][$](0[4-9]|[12][0-9]|3[01])[$][./A-Za-z0-9]{53}$'
        AND NOT EXISTS (SELECT FROM public.staff_initial_credentials c WHERE c.user_id=u.id)
        AND NOT EXISTS (SELECT FROM public.staff_roles other
          WHERE other.staff_profile_id=sp.id AND other.role_id<>r.id)
    )) THEN
    RAISE EXCEPTION 'Explicit, eligible legacy Admin selections and a clean role catalogue are required';
  END IF;
END $$;

ALTER TABLE public.roles DROP CONSTRAINT roles_legacy_names_check,
  ADD CONSTRAINT roles_legacy_names_check CHECK (
    (name IN ('ADMIN','CAFE_STAFF','SUPER_ADMIN','SYSTEM_ADMIN')
      OR code IN ('ADMIN','CAFE_STAFF','SUPER_ADMIN','SYSTEM_ADMIN')) IS FALSE OR name=code),
  ADD CONSTRAINT roles_protected_admin_check CHECK (
    code NOT IN ('SUPER_ADMIN','SYSTEM_ADMIN') OR (is_system AND is_active));
ALTER TABLE public.staff_profiles ADD COLUMN admin_auth_version uuid NOT NULL DEFAULT gen_random_uuid();
ALTER TABLE public.staff_sessions DROP CONSTRAINT staff_sessions_admin_scope_check,
  ADD CONSTRAINT staff_sessions_admin_scope_check CHECK (
    portal='admin' AND role_at_issue IN ('ADMIN','SUPER_ADMIN','SYSTEM_ADMIN'));

INSERT INTO public.roles (name,code,display_name,is_system,description) VALUES
  ('SUPER_ADMIN','SUPER_ADMIN','Super Admin',true,'Protected business and technical administration'),
  ('SYSTEM_ADMIN','SYSTEM_ADMIN','System Admin',true,'Protected technical operations');

CREATE TEMP TABLE admin_grants (code text PRIMARY KEY, technical boolean NOT NULL) ON COMMIT DROP;
INSERT INTO admin_grants VALUES
  ('admin.portal.access', true),
  ('admin.pods.maintenance', true),
  ('admin.pods.monitor', true),
  ('admin.bookings.monitor', true),
  ('admin.cafe_orders.monitor', true),
  ('admin.booking_config.monitor', true),
  ('admin.inventory.monitor', true),
  ('admin.system.health', true),
  ('admin.system.events', true),
  ('admin.system.settings', true),
  ('admin.system.integrations', true),
  ('admin.portal.full_access', false),
  ('admin.bookings.read', false),
  ('admin.bookings.export', false),
  ('admin.booking_config.read', false),
  ('admin.booking_config.update', false),
  ('admin.booking_config.publish', false),
  ('admin.pricing.read', false),
  ('admin.pricing.update', false),
  ('admin.pods.read', false),
  ('admin.pods.update', false),
  ('admin.cafe_orders.read', false),
  ('admin.cafe_sales.read', false),
  ('admin.staff_accounts.read', false),
  ('admin.staff_accounts.manage', false),
  ('admin.roles.read', false),
  ('admin.roles.manage', false),
  ('admin.admin_membership.manage', false),
  ('admin.audit_logs.read', false),
  ('admin.cafe_refunds.refund', false),
  ('admin.payments.read', false),
  ('admin.payments.refund', false),
  ('admin.wallets.read', false),
  ('admin.wallets.update', false),
  ('admin.users.read', false),
  ('admin.users.manage', false),
  ('admin.cms.read', false),
  ('admin.cms.update', false),
  ('admin.cms.publish', false),
  ('admin.chatbot.read', false),
  ('admin.chatbot.update', false),
  ('admin.chatbot.publish', false),
  ('admin.promotions.read', false),
  ('admin.promotions.update', false),
  ('admin.security.manage', false),
  ('admin.system.manage', false),
  ('admin.cafe_menu.read', false),
  ('admin.cafe_menu.create', false),
  ('admin.cafe_menu.update', false),
  ('admin.cafe_menu.remove', false),
  ('admin.cafe_menu.set_availability', false),
  ('admin.cafe_categories.read', false),
  ('admin.cafe_categories.create', false),
  ('admin.cafe_categories.update', false),
  ('admin.cafe_categories.remove', false),
  ('admin.cafe_categories.set_active', false);

DO $$
BEGIN
  IF EXISTS (SELECT FROM admin_grants g JOIN public.permissions p USING (code)
    WHERE p.is_operationally_assignable OR NOT p.is_active OR p.module <> 'admin')
    OR EXISTS (SELECT FROM public.role_permissions rp JOIN public.permissions p ON p.id=rp.permission_id
      JOIN public.roles r ON r.id=rp.role_id WHERE p.code LIKE 'admin.%' AND NOT r.is_system) THEN
    RAISE EXCEPTION 'Conflicting administrative permission metadata or grants';
  END IF;
END $$;
CREATE TEMP TABLE new_admin_permissions ON COMMIT DROP AS
SELECT code FROM admin_grants WHERE NOT EXISTS (SELECT FROM public.permissions p WHERE p.code=admin_grants.code);
INSERT INTO public.permissions (code,module,display_name,description,is_operationally_assignable)
SELECT code,'admin',code,'Protected administrator permission',false FROM admin_grants
ON CONFLICT (code) DO NOTHING;
INSERT INTO public.role_permissions (role_id,permission_id)
SELECT r.id,p.id FROM admin_grants g JOIN public.permissions p USING (code)
JOIN public.roles r ON r.code='SUPER_ADMIN' OR (r.code='SYSTEM_ADMIN' AND g.technical);

-- Preserve the original anchor metadata for a checked rollback.
INSERT INTO public.staff_management_audit (actor_id,target_id,action,before_values,after_values,correlation_id)
SELECT a.user_id,a.user_id,'admin.phase02.cutover',
  jsonb_build_object('profile',sp.id,'assigned_by',sr.assigned_by,'assigned_at',sr.assigned_at),
  jsonb_build_object('role',a.role_code,'new_permissions',
    (SELECT jsonb_agg(code ORDER BY code) FROM new_admin_permissions)),gen_random_uuid()
FROM admin_selection a JOIN public.staff_profiles sp ON sp.user_id=a.user_id
JOIN public.staff_roles sr ON sr.staff_profile_id=sp.id AND sr.role_id=sp.role_id;

-- Both tab-v1 and browser-v1 refresh credentials belong to the parent Admin
-- session. Retire every open family, including unselected legacy accounts.
UPDATE public.staff_sessions SET revoked_at=greatest(last_activity_at,clock_timestamp()),revocation_reason='role_changed'
WHERE portal='admin' AND revoked_at IS NULL;

CREATE VIEW public.fitpod_eligible_super_admins AS
SELECT u.id FROM public.users u JOIN public.staff_profiles sp ON sp.user_id=u.id
JOIN public.roles r ON r.id=sp.role_id
JOIN public.staff_roles sr ON sr.staff_profile_id=sp.id AND sr.role_id=r.id
WHERE u.user_type='STAFF' AND u.account_status='ACTIVE' AND u.deleted_at IS NULL
  AND u.password_hash ~ '^[$]2[aby][$](0[4-9]|[12][0-9]|3[01])[$][./A-Za-z0-9]{53}$'
  AND r.name='SUPER_ADMIN' AND r.code='SUPER_ADMIN' AND r.is_active AND r.is_system
  AND NOT EXISTS (SELECT FROM (VALUES ('admin.portal.access'),('admin.portal.full_access'),
    ('admin.admin_membership.manage')) AS required(code)
    WHERE NOT EXISTS (SELECT FROM public.role_permissions rp JOIN public.permissions p ON p.id=rp.permission_id
      WHERE rp.role_id=r.id AND p.code=required.code AND p.is_active AND NOT p.is_operationally_assignable));
REVOKE ALL ON public.fitpod_eligible_super_admins FROM PUBLIC;

DO $$
BEGIN
  IF to_regprocedure('public.fitpod_staff_login_credential(text)') IS NOT NULL THEN
CREATE OR REPLACE FUNCTION public.fitpod_staff_login_credential(email_input text)
RETURNS TABLE(id uuid,password_hash text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $fn$
  SELECT u.id,u.password_hash FROM public.users u JOIN public.staff_profiles p ON p.user_id=u.id
  WHERE lower(btrim(u.email))=email_input AND u.user_type='STAFF'
    AND u.account_status='ACTIVE' AND u.deleted_at IS NULL
    AND NOT EXISTS (SELECT FROM public.roles r WHERE r.id=p.role_id AND r.code IN ('ADMIN','SUPER_ADMIN','SYSTEM_ADMIN'))
  LIMIT 2
$fn$;
CREATE OR REPLACE FUNCTION public.fitpod_staff_credential_matches(subject_id uuid, expected_hash text)
RETURNS boolean LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $fn$
  SELECT EXISTS (
    SELECT FROM public.users u JOIN public.staff_profiles p ON p.user_id=u.id
    WHERE u.id=subject_id AND u.user_type='STAFF'
      AND u.password_hash=coalesce(expected_hash,'!staff-setup-pending')
      AND NOT EXISTS (SELECT FROM public.roles r WHERE r.id=p.role_id AND r.code IN ('ADMIN','SUPER_ADMIN','SYSTEM_ADMIN')))
$fn$;
  END IF;
END $$;

-- Shared Staff uses an excluded-subject overload. The isolated fixture uses zero arguments.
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
          WHERE p.user_id=OLD.id AND r.code='SUPER_ADMIN';
      END IF;
    END IF;
  ELSIF TG_TABLE_NAME='staff_profiles' THEN
    IF TG_OP='DELETE' OR ROW(NEW.user_id,NEW.role_id) IS DISTINCT FROM ROW(OLD.user_id,OLD.role_id) THEN
      SELECT OLD.user_id INTO subject FROM public.roles r JOIN public.users u ON u.id=OLD.user_id
        WHERE r.id=OLD.role_id AND r.code='SUPER_ADMIN' AND u.user_type='STAFF'
          AND u.account_status='ACTIVE' AND u.deleted_at IS NULL;
    END IF;
  ELSIF OLD.code IN ('ADMIN','SUPER_ADMIN','SYSTEM_ADMIN') THEN
    IF TG_OP='DELETE' OR ROW(NEW.code,NEW.name,NEW.is_active,NEW.is_system)
      IS DISTINCT FROM ROW(OLD.code,OLD.name,OLD.is_active,OLD.is_system) THEN
      RAISE EXCEPTION 'The administrator role is protected' USING ERRCODE='23514';
    END IF;
  END IF;
  IF subject IS NOT NULL THEN
    UPDATE public.staff_management_admin_guard SET generation=generation+1 WHERE singleton;
    IF NOT FOUND OR NOT public.staff_management_eligible_admin(subject) THEN
      RAISE EXCEPTION 'At least one eligible Super Admin is required' USING ERRCODE='23514';
    END IF;
  END IF;
  IF TG_OP='DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END $fn$;
    CREATE OR REPLACE FUNCTION public.staff_management_eligible_admin(excluded uuid DEFAULT NULL) RETURNS boolean
    LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $fn$
      SELECT EXISTS (SELECT FROM public.fitpod_eligible_super_admins WHERE excluded IS NULL OR id<>excluded)
    $fn$;
  ELSE
    CREATE OR REPLACE FUNCTION public.staff_management_eligible_admin() RETURNS boolean
    LANGUAGE sql VOLATILE SET search_path = pg_catalog, public AS $fn$
      SELECT EXISTS (SELECT FROM public.fitpod_eligible_super_admins)
    $fn$;
  END IF;
END $$;

INSERT INTO public.staff_roles (staff_profile_id,role_id)
SELECT sp.id,r.id FROM admin_selection a JOIN public.staff_profiles sp ON sp.user_id=a.user_id
JOIN public.roles r ON r.code=a.role_code;
UPDATE public.staff_profiles sp SET role_id=r.id
FROM admin_selection a JOIN public.roles r ON r.code=a.role_code WHERE sp.user_id=a.user_id;
DELETE FROM public.staff_roles sr USING public.staff_profiles sp,admin_selection a,public.roles r
WHERE sp.user_id=a.user_id AND sr.staff_profile_id=sp.id AND sr.role_id=r.id AND r.code='ADMIN';

-- Serialize competing statements on the existing guard row. A stale snapshot
-- fails serialization at higher isolation levels instead of admitting write skew.
CREATE FUNCTION public.fitpod_guard_super_admin() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
BEGIN
  UPDATE public.staff_management_admin_guard SET generation=generation+1 WHERE singleton;
  IF NOT FOUND OR NOT EXISTS (SELECT FROM public.fitpod_eligible_super_admins) THEN
    RAISE EXCEPTION 'At least one eligible Super Admin is required' USING ERRCODE='23514';
  END IF;
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.fitpod_guard_super_admin() FROM PUBLIC;
CREATE TRIGGER fitpod_guard_super_admin AFTER UPDATE OF user_type,account_status,deleted_at,password_hash OR DELETE ON public.users
FOR EACH STATEMENT EXECUTE FUNCTION public.fitpod_guard_super_admin();
CREATE TRIGGER fitpod_guard_super_admin AFTER UPDATE OF role_id,user_id OR DELETE ON public.staff_profiles
FOR EACH STATEMENT EXECUTE FUNCTION public.fitpod_guard_super_admin();
CREATE TRIGGER fitpod_guard_super_admin AFTER UPDATE OR DELETE ON public.staff_roles
FOR EACH STATEMENT EXECUTE FUNCTION public.fitpod_guard_super_admin();
CREATE TRIGGER fitpod_guard_super_admin AFTER UPDATE OF name,code,is_active,is_system OR DELETE ON public.roles
FOR EACH STATEMENT EXECUTE FUNCTION public.fitpod_guard_super_admin();
CREATE TRIGGER fitpod_guard_super_admin AFTER UPDATE OF code,is_active,is_operationally_assignable OR DELETE ON public.permissions
FOR EACH STATEMENT EXECUTE FUNCTION public.fitpod_guard_super_admin();
CREATE TRIGGER fitpod_guard_super_admin AFTER UPDATE OR DELETE ON public.role_permissions
FOR EACH STATEMENT EXECUTE FUNCTION public.fitpod_guard_super_admin();

-- Rotate the stateless token binding and retire both persistent families in the same transaction.
CREATE FUNCTION public.fitpod_retire_admin_access() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE subject uuid;
DECLARE reason text := 'role_changed';
BEGIN
  IF TG_TABLE_NAME='users' THEN
    IF ROW(NEW.user_type,NEW.account_status,NEW.deleted_at,NEW.password_hash)
        IS NOT DISTINCT FROM ROW(OLD.user_type,OLD.account_status,OLD.deleted_at,OLD.password_hash) THEN RETURN NEW; END IF;
    subject := OLD.id;
    reason := CASE WHEN NEW.deleted_at IS NOT NULL THEN 'account_deleted'
      WHEN NEW.account_status <> 'ACTIVE' THEN 'account_suspended' ELSE 'operator_revoked' END;
  ELSIF TG_TABLE_NAME='staff_profiles' THEN
    IF ROW(NEW.user_id,NEW.role_id) IS NOT DISTINCT FROM ROW(OLD.user_id,OLD.role_id) THEN RETURN NEW; END IF;
    subject := OLD.user_id;
  ELSE
    IF NOT EXISTS (SELECT FROM public.roles WHERE id=OLD.role_id AND code IN ('SUPER_ADMIN','SYSTEM_ADMIN'))
      THEN RETURN OLD; END IF;
    SELECT user_id INTO subject FROM public.staff_profiles WHERE id=OLD.staff_profile_id;
  END IF;
  UPDATE public.staff_profiles SET admin_auth_version=gen_random_uuid() WHERE user_id=subject;
  UPDATE public.staff_sessions SET revoked_at=greatest(last_activity_at,clock_timestamp()),revocation_reason=reason
    WHERE user_id=subject AND revoked_at IS NULL;
  UPDATE public.staff_portal_sessions SET revoked_at=greatest(last_activity_at,clock_timestamp())
    WHERE user_id=subject AND revoked_at IS NULL;
  IF TG_OP='DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.fitpod_retire_admin_access() FROM PUBLIC;
CREATE TRIGGER fitpod_retire_admin_access AFTER UPDATE OF user_type,account_status,deleted_at,password_hash
  ON public.users FOR EACH ROW EXECUTE FUNCTION public.fitpod_retire_admin_access();
CREATE TRIGGER fitpod_retire_admin_access AFTER UPDATE OF role_id,user_id ON public.staff_profiles
  FOR EACH ROW EXECUTE FUNCTION public.fitpod_retire_admin_access();
CREATE TRIGGER fitpod_retire_admin_access AFTER DELETE OR UPDATE ON public.staff_roles
  FOR EACH ROW EXECUTE FUNCTION public.fitpod_retire_admin_access();

-- Only an already protected principal can change between the two protected roles.
CREATE FUNCTION public.fitpod_change_admin_role(actor uuid, target uuid, requested text, expected_version text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE profile uuid;
DECLARE previous uuid;
DECLARE previous_code text;
DECLARE next_role uuid;
BEGIN
  PERFORM pg_advisory_xact_lock(46190,1);
  IF actor IS NULL OR actor=target OR requested NOT IN ('SUPER_ADMIN','SYSTEM_ADMIN') THEN
    RAISE EXCEPTION 'Protected role change denied' USING ERRCODE='42501';
  END IF;
  PERFORM 1 FROM public.users u JOIN public.staff_profiles sp ON sp.user_id=u.id
    WHERE u.id=actor FOR SHARE OF u,sp;
  IF NOT EXISTS (SELECT FROM public.fitpod_eligible_super_admins WHERE id=actor) THEN
    RAISE EXCEPTION 'Protected role change denied' USING ERRCODE='42501';
  END IF;
  SELECT sp.id,r.id,r.code INTO profile,previous,previous_code
    FROM public.staff_profiles sp JOIN public.roles r ON r.id=sp.role_id
    JOIN public.staff_roles sr ON sr.staff_profile_id=sp.id AND sr.role_id=r.id
    JOIN public.users u ON u.id=sp.user_id
    WHERE u.id=target AND u.user_type='STAFF' AND u.account_status='ACTIVE' AND u.deleted_at IS NULL
      AND u.updated_at::text=expected_version AND r.code IN ('SUPER_ADMIN','SYSTEM_ADMIN')
    FOR UPDATE OF u,sp;
  SELECT id INTO next_role FROM public.roles WHERE code=requested AND is_active AND is_system;
  IF profile IS NULL OR next_role IS NULL OR previous=next_role THEN
    RAISE EXCEPTION 'Protected account unavailable or changed' USING ERRCODE='23514';
  END IF;
  INSERT INTO public.staff_roles(staff_profile_id,role_id,assigned_by) VALUES (profile,next_role,actor);
  UPDATE public.staff_profiles SET role_id=next_role WHERE id=profile;
  DELETE FROM public.staff_roles WHERE staff_profile_id=profile AND role_id=previous;
  UPDATE public.users SET updated_at=clock_timestamp() WHERE id=target;
  INSERT INTO public.staff_management_audit (actor_id,target_id,action,before_values,after_values,correlation_id)
    VALUES (actor,target,'admin.role_changed',jsonb_build_object('role',previous_code),
      jsonb_build_object('role',requested),gen_random_uuid());
END $$;
REVOKE ALL ON FUNCTION public.fitpod_change_admin_role(uuid,uuid,text,text) FROM PUBLIC;
DO $$
BEGIN
  IF to_regrole('fitpod_shared_runtime') IS NOT NULL THEN
    GRANT EXECUTE ON FUNCTION public.fitpod_change_admin_role(uuid,uuid,text,text) TO fitpod_shared_runtime;
    GRANT SELECT (admin_auth_version) ON public.staff_profiles TO fitpod_shared_runtime;
  END IF;
  IF to_regprocedure('public.fitpod_staff_login_credential(text)') IS NOT NULL THEN
    GRANT SELECT (admin_auth_version) ON public.staff_profiles TO fitpod_staff_runtime;
  END IF;
  IF NOT public.staff_management_eligible_admin() THEN RAISE EXCEPTION 'No eligible Super Admin'; END IF;
END $$;

-- Record the database clock at the end of cutover, after legacy issuance has
-- been drained. The existing guard is protected from application runtime writes.
ALTER TABLE public.staff_management_admin_guard
  ADD COLUMN admin_cutover_at timestamptz NOT NULL DEFAULT clock_timestamp();
COMMIT;

