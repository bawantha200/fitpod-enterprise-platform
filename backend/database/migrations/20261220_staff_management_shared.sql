BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '25s';
SELECT pg_advisory_xact_lock(46190, 0);
DO $$
DECLARE branch text := current_setting('neon.branch_id', true);
BEGIN
  IF current_setting('fitpod.shared_staff_sha256', true) IS NULL
     OR current_setting('fitpod.shared_staff_sha256', true) !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'Run the checksum-pinned Staff migration runner';
  END IF;
  IF current_setting('fitpod.shared_staff_target', true) = 'production' THEN
    IF current_database() <> 'fitpod_db' OR branch IS DISTINCT FROM 'br-green-sunset-ao1gag58'
       OR pg_is_in_recovery() OR current_setting('fitpod.shared_staff_production_approval', true)
         IS DISTINCT FROM 'fitpod_db:production:staff-migration' THEN
      RAISE EXCEPTION 'Shared Staff migration target or approval mismatch';
    END IF;
  ELSIF current_setting('fitpod.shared_staff_target', true) = 'disposable' THEN
    IF inet_server_addr() IS DISTINCT FROM '127.0.0.1'::inet OR current_user <> 'fitpod_fixture'
       OR current_database() <> 'postgres' OR nullif(branch,'') IS NOT NULL
       OR current_setting('data_directory') !~ 'fitpod-staff-session-test-' THEN
      RAISE EXCEPTION 'Disposable Staff migration identity mismatch';
    END IF;
  ELSE
    RAISE EXCEPTION 'Shared Staff migration target missing';
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT FROM public.fitpod_staff_schema_history WHERE migration_id='staff_portal_shared' AND rolled_back_at IS NULL)
    OR EXISTS (SELECT FROM public.fitpod_staff_schema_history WHERE migration_id='staff_management_shared')
    OR NOT EXISTS (SELECT FROM pg_constraint WHERE conrelid='public.roles'::regclass AND conname='roles_name_check' AND convalidated)
    OR NOT EXISTS (SELECT FROM pg_attribute WHERE attrelid='public.staff_profiles'::regclass AND attname='role_id' AND attnotnull)
    OR EXISTS (SELECT FROM public.fitpod_staff_activation WHERE staff_api OR expanded_authorization OR management_reads OR expanded_writers) THEN
    RAISE EXCEPTION 'Staff management prerequisite, legacy schema, or history mismatch';
  END IF;
END $$;
LOCK TABLE public.roles, public.staff_profiles IN ACCESS EXCLUSIVE MODE;
ALTER TABLE public.roles ADD COLUMN display_name varchar(120), ALTER COLUMN name TYPE varchar(63);
ALTER TABLE public.roles DROP CONSTRAINT roles_name_check;
ALTER TABLE public.roles ADD CONSTRAINT roles_legacy_names_check CHECK (
  (name IN ('ADMIN','CAFE_STAFF') OR code IN ('ADMIN','CAFE_STAFF')) IS FALSE OR name = code
);
ALTER TABLE public.staff_profiles ALTER COLUMN role_id DROP NOT NULL;

CREATE TABLE public.staff_initial_credentials (
  user_id uuid PRIMARY KEY REFERENCES public.staff_profiles(user_id) ON DELETE CASCADE,
  token_digest bytea NOT NULL UNIQUE CHECK (octet_length(token_digest) = 32),
  expires_at timestamptz NOT NULL
);
CREATE TABLE public.staff_management_audit (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  actor_id uuid NOT NULL,
  target_id uuid NOT NULL,
  action text NOT NULL,
  before_values jsonb,
  after_values jsonb,
  correlation_id uuid NOT NULL UNIQUE,
  occurred_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE TABLE public.staff_management_admin_guard (
  singleton boolean PRIMARY KEY CHECK (singleton),
  generation bigint NOT NULL
);
INSERT INTO public.staff_management_admin_guard VALUES (true,0);

CREATE FUNCTION public.staff_management_eligible_admin(excluded uuid DEFAULT NULL) RETURNS boolean
LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
  SELECT EXISTS (
    SELECT FROM public.users u JOIN public.staff_profiles p ON p.user_id=u.id
    JOIN public.roles r ON r.id=p.role_id
    WHERE (excluded IS NULL OR u.id <> excluded) AND u.user_type='STAFF'
      AND u.account_status='ACTIVE' AND u.deleted_at IS NULL
      AND r.name='ADMIN' AND r.code='ADMIN' AND r.is_active AND r.is_system)
$$;

CREATE FUNCTION public.staff_management_guard_anchor() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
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
END $$;

DO $$
BEGIN
  IF NOT public.staff_management_eligible_admin() THEN
    RAISE EXCEPTION 'An eligible legacy Admin is required';
  END IF;
END $$;
CREATE TRIGGER staff_management_guard_anchor BEFORE UPDATE OF user_type,account_status,deleted_at OR DELETE
ON public.users FOR EACH ROW EXECUTE FUNCTION public.staff_management_guard_anchor();
CREATE TRIGGER staff_management_guard_anchor BEFORE UPDATE OF role_id,user_id OR DELETE
ON public.staff_profiles FOR EACH ROW EXECUTE FUNCTION public.staff_management_guard_anchor();
CREATE TRIGGER staff_management_guard_anchor BEFORE UPDATE OF name,code,is_active,is_system OR DELETE
ON public.roles FOR EACH ROW EXECUTE FUNCTION public.staff_management_guard_anchor();

-- Invoker function to enforce the dedicated runtime group's write boundary even outside the HTTP service.
CREATE FUNCTION public.fitpod_staff_runtime_write_scope() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE assigned_role uuid;
BEGIN
  IF current_user = pg_get_userbyid((SELECT relowner FROM pg_class WHERE oid='public.roles'::regclass))
    OR NOT pg_has_role(current_user,'fitpod_staff_runtime','USAGE') THEN
    IF TG_OP='DELETE' THEN RETURN OLD; END IF;
    RETURN NEW;
  END IF;
  IF TG_TABLE_NAME='users' THEN
    IF NEW.user_type <> 'STAFF'
      OR (TG_OP='UPDATE' AND EXISTS (SELECT FROM public.staff_profiles p JOIN public.roles r ON r.id=p.role_id
        WHERE p.user_id=OLD.id AND (r.is_system OR r.code='ADMIN'))) THEN
      RAISE EXCEPTION 'Staff runtime cannot write protected or customer identities' USING ERRCODE='42501';
    END IF;
  ELSIF TG_TABLE_NAME='staff_profiles' THEN
    IF (TG_OP='INSERT' AND NEW.role_id IS NOT NULL)
      OR NOT EXISTS (SELECT FROM public.users u WHERE u.id=NEW.user_id AND u.user_type='STAFF')
      OR EXISTS (SELECT FROM public.roles r WHERE r.id=NEW.role_id AND (r.is_system OR r.code='ADMIN')) THEN
      RAISE EXCEPTION 'Staff runtime cannot write a protected profile or create a legacy anchor' USING ERRCODE='42501';
    END IF;
  ELSIF TG_TABLE_NAME='roles' THEN
    IF NEW.is_system OR NEW.code IN ('ADMIN','CAFE_STAFF','DEVELOPMENT_STAFF') THEN
      RAISE EXCEPTION 'Staff runtime cannot write a reserved role' USING ERRCODE='42501';
    END IF;
  ELSE
    assigned_role := CASE WHEN TG_OP='DELETE' THEN OLD.role_id ELSE NEW.role_id END;
    IF EXISTS (SELECT FROM public.roles r WHERE r.id=assigned_role AND (r.is_system OR r.code IN ('ADMIN','CAFE_STAFF'))) THEN
      RAISE EXCEPTION 'Staff runtime cannot change protected assignments or grants' USING ERRCODE='42501';
    END IF;
    IF TG_TABLE_NAME='role_permissions' AND TG_OP='INSERT' THEN
      IF NOT EXISTS (SELECT FROM public.permissions p WHERE p.id=NEW.permission_id AND p.is_operationally_assignable
                      AND p.is_active AND p.code NOT LIKE 'admin.%') THEN
        RAISE EXCEPTION 'Staff runtime cannot grant a protected or inactive permission' USING ERRCODE='42501';
      END IF;
    END IF;
  END IF;
  IF TG_OP='DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER fitpod_staff_runtime_write_scope BEFORE INSERT OR UPDATE ON public.users
FOR EACH ROW EXECUTE FUNCTION public.fitpod_staff_runtime_write_scope();
CREATE TRIGGER fitpod_staff_runtime_write_scope BEFORE INSERT OR UPDATE ON public.staff_profiles
FOR EACH ROW EXECUTE FUNCTION public.fitpod_staff_runtime_write_scope();
CREATE TRIGGER fitpod_staff_runtime_write_scope BEFORE INSERT OR UPDATE ON public.roles
FOR EACH ROW EXECUTE FUNCTION public.fitpod_staff_runtime_write_scope();
CREATE TRIGGER fitpod_staff_runtime_write_scope BEFORE INSERT OR DELETE ON public.staff_roles
FOR EACH ROW EXECUTE FUNCTION public.fitpod_staff_runtime_write_scope();
CREATE TRIGGER fitpod_staff_runtime_write_scope BEFORE INSERT OR DELETE ON public.role_permissions
FOR EACH ROW EXECUTE FUNCTION public.fitpod_staff_runtime_write_scope();
REVOKE ALL ON FUNCTION public.fitpod_staff_runtime_write_scope() FROM PUBLIC;

REVOKE ALL ON FUNCTION public.staff_management_eligible_admin(uuid), public.staff_management_guard_anchor() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.staff_management_eligible_admin(uuid) TO fitpod_staff_runtime;
REVOKE ALL ON public.staff_initial_credentials,public.staff_management_audit,public.staff_management_admin_guard FROM PUBLIC;
GRANT INSERT (name,email,password_hash,user_type,account_status), UPDATE (name,password_hash,account_status,updated_at)
  ON public.users TO fitpod_staff_runtime;
GRANT INSERT (user_id,role_id,employee_code,phone,joined_date), UPDATE (joined_date)
  ON public.staff_profiles TO fitpod_staff_runtime;
GRANT INSERT (code,name,display_name,description), UPDATE (display_name,description,is_active,deactivated_at,updated_at)
  ON public.roles TO fitpod_staff_runtime;
GRANT INSERT, DELETE ON public.staff_roles,public.role_permissions TO fitpod_staff_runtime;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.staff_initial_credentials TO fitpod_staff_runtime;
GRANT INSERT ON public.staff_management_audit TO fitpod_staff_runtime;
INSERT INTO public.fitpod_staff_schema_history(migration_id,sha256)
VALUES ('staff_management_shared',current_setting('fitpod.shared_staff_sha256'));
COMMIT;
