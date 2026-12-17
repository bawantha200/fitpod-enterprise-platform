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

CREATE TABLE IF NOT EXISTS public.fitpod_staff_schema_history (
  migration_id text PRIMARY KEY,
  sha256 text NOT NULL CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  applied_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  rolled_back_at timestamptz,
  rollback_sha256 text CHECK (rollback_sha256 IS NULL OR rollback_sha256 ~ '^[0-9a-f]{64}$'),
  CHECK ((rollback_sha256 IS NULL) = (rolled_back_at IS NULL))
);
REVOKE ALL ON public.fitpod_staff_schema_history FROM PUBLIC;
DO $$
BEGIN
  IF to_regclass('public.staff_roles') IS NULL OR to_regclass('public.permissions') IS NULL
     OR to_regclass('public.role_permissions') IS NULL OR to_regclass('public.staff_sessions') IS NULL
     OR to_regclass('public.staff_refresh_tokens') IS NULL
     OR NOT EXISTS (SELECT FROM pg_constraint WHERE conrelid='public.staff_sessions'::regclass
             AND conname='staff_sessions_admin_scope_check' AND convalidated)
     OR to_regrole('fitpod_staff_runtime') IS NULL
     OR EXISTS (SELECT FROM pg_roles WHERE rolname='fitpod_staff_runtime' AND (rolcanlogin OR rolsuper OR rolbypassrls))
     OR EXISTS (SELECT FROM public.fitpod_staff_schema_history WHERE migration_id='staff_portal_shared') THEN
    RAISE EXCEPTION 'Existing RBAC, Admin session, runtime role or history preflight failed';
  END IF;
END $$;

CREATE TABLE public.staff_portal_sessions (
  token_digest bytea PRIMARY KEY CHECK (octet_length(token_digest) = 32),
  user_id uuid NOT NULL REFERENCES public.staff_profiles(user_id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL,
  last_activity_at timestamptz NOT NULL,
  revoked_at timestamptz,
  CHECK (last_activity_at >= created_at AND last_activity_at < created_at + interval '12 hours')
);
CREATE INDEX staff_portal_sessions_user_idx ON public.staff_portal_sessions(user_id);

CREATE FUNCTION public.revoke_staff_portal_sessions_on_account_change()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF (OLD.user_type = 'STAFF' OR NEW.user_type = 'STAFF') AND ROW(NEW.account_status, NEW.user_type, NEW.deleted_at, NEW.password_hash)
    IS DISTINCT FROM ROW(OLD.account_status, OLD.user_type, OLD.deleted_at, OLD.password_hash) THEN
    UPDATE public.staff_portal_sessions SET revoked_at = clock_timestamp()
    WHERE user_id = NEW.id AND revoked_at IS NULL;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER staff_portal_account_change AFTER UPDATE OF account_status, user_type, deleted_at, password_hash
ON public.users FOR EACH ROW EXECUTE FUNCTION public.revoke_staff_portal_sessions_on_account_change();

CREATE TABLE public.staff_menu_availability_audit (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  actor_user_id uuid NOT NULL REFERENCES public.users(id),
  item_id uuid NOT NULL REFERENCES public.cafe_items(id),
  previous_available boolean NOT NULL,
  new_available boolean NOT NULL,
  changed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CHECK (previous_available <> new_available)
);

REVOKE ALL ON FUNCTION public.revoke_staff_portal_sessions_on_account_change() FROM PUBLIC;

CREATE FUNCTION public.fitpod_staff_login_credential(email_input text)
RETURNS TABLE(id uuid,password_hash text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
  SELECT u.id,u.password_hash FROM public.users u JOIN public.staff_profiles p ON p.user_id=u.id
  WHERE lower(btrim(u.email))=email_input AND u.user_type='STAFF'
    AND u.account_status='ACTIVE' AND u.deleted_at IS NULL
    AND NOT EXISTS (SELECT FROM public.roles r WHERE r.id=p.role_id AND r.code='ADMIN')
  LIMIT 2
$$;
CREATE FUNCTION public.fitpod_staff_credential_matches(subject_id uuid, expected_hash text)
RETURNS boolean LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
  SELECT EXISTS (
    SELECT FROM public.users u JOIN public.staff_profiles p ON p.user_id=u.id
    WHERE u.id=subject_id AND u.user_type='STAFF'
      AND u.password_hash=coalesce(expected_hash,'!staff-setup-pending')
      AND NOT EXISTS (SELECT FROM public.roles r WHERE r.id=p.role_id AND r.code='ADMIN'))
$$;
REVOKE ALL ON FUNCTION public.fitpod_staff_login_credential(text),public.fitpod_staff_credential_matches(uuid,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.fitpod_staff_login_credential(text),public.fitpod_staff_credential_matches(uuid,text) TO fitpod_staff_runtime;
REVOKE ALL ON public.staff_portal_sessions, public.staff_menu_availability_audit FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO fitpod_staff_runtime;
GRANT SELECT ON public.roles, public.staff_roles, public.permissions, public.role_permissions, public.cafe_categories TO fitpod_staff_runtime;
GRANT SELECT (id,name,email,user_type,account_status,deleted_at,updated_at) ON public.users TO fitpod_staff_runtime;
GRANT UPDATE (updated_at) ON public.users TO fitpod_staff_runtime;
GRANT SELECT (id,user_id,role_id,employee_code,phone,joined_date), UPDATE (phone)
  ON public.staff_profiles TO fitpod_staff_runtime;
GRANT SELECT ON public.cafe_items TO fitpod_staff_runtime;
GRANT UPDATE (is_available,updated_at) ON public.cafe_items TO fitpod_staff_runtime;
GRANT SELECT, INSERT, UPDATE ON public.staff_portal_sessions TO fitpod_staff_runtime;
GRANT INSERT ON public.staff_menu_availability_audit TO fitpod_staff_runtime;

CREATE TABLE public.fitpod_staff_activation (
  singleton boolean PRIMARY KEY CHECK (singleton),
  staff_api boolean NOT NULL DEFAULT false,
  expanded_authorization boolean NOT NULL DEFAULT false,
  management_reads boolean NOT NULL DEFAULT false,
  expanded_writers boolean NOT NULL DEFAULT false,
  CHECK (NOT staff_api OR expanded_authorization),
  CHECK (NOT expanded_writers OR (expanded_authorization AND management_reads))
);
INSERT INTO public.fitpod_staff_activation(singleton) VALUES (true);
REVOKE ALL ON public.fitpod_staff_activation FROM PUBLIC;
GRANT SELECT ON public.fitpod_staff_activation, public.fitpod_staff_schema_history TO fitpod_staff_runtime;
INSERT INTO public.fitpod_staff_schema_history(migration_id,sha256)
VALUES ('staff_portal_shared',current_setting('fitpod.shared_staff_sha256'));
COMMIT;
