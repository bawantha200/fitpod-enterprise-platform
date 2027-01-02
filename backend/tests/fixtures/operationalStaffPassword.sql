-- Disposable test schema for the existing restricted-role password write contract.
CREATE ROLE fitpod_staff_runtime NOLOGIN;
CREATE TABLE public.users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL, email text NOT NULL UNIQUE, password_hash text NOT NULL,
  user_type text NOT NULL, account_status text NOT NULL DEFAULT 'ACTIVE',
  deleted_at timestamptz, updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE public.roles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), code text NOT NULL UNIQUE, name text NOT NULL,
  display_name text, is_active boolean NOT NULL DEFAULT true, is_system boolean NOT NULL DEFAULT false
);
CREATE TABLE public.staff_profiles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL UNIQUE REFERENCES public.users(id),
  role_id uuid REFERENCES public.roles(id), employee_code text, phone text, joined_date date
);
CREATE TABLE public.staff_roles (
  staff_profile_id uuid REFERENCES public.staff_profiles(id), role_id uuid REFERENCES public.roles(id),
  PRIMARY KEY (staff_profile_id, role_id)
);
CREATE TABLE public.permissions (id uuid PRIMARY KEY, code text, is_active boolean, is_operationally_assignable boolean);
CREATE TABLE public.role_permissions (role_id uuid, permission_id uuid);
CREATE TABLE public.staff_portal_sessions (
  token_digest bytea PRIMARY KEY, user_id uuid NOT NULL REFERENCES public.staff_profiles(user_id),
  created_at timestamptz NOT NULL, last_activity_at timestamptz NOT NULL, revoked_at timestamptz
);
CREATE TABLE public.staff_management_audit (
  actor_id uuid NOT NULL, target_id uuid NOT NULL, action text NOT NULL,
  before_values jsonb, after_values jsonb, correlation_id uuid NOT NULL UNIQUE
);
CREATE TABLE public.staff_initial_credentials (user_id uuid PRIMARY KEY, token_digest bytea UNIQUE, expires_at timestamptz);
CREATE TABLE public.fitpod_staff_activation (
  singleton boolean PRIMARY KEY, staff_api boolean, expanded_authorization boolean, expanded_writers boolean
);
INSERT INTO public.fitpod_staff_activation VALUES (true,true,true,true);
CREATE TABLE public.revoked_auth_sessions (token_hash text PRIMARY KEY, expires_at timestamptz);

CREATE FUNCTION public.fitpod_staff_login_credential(email_input text)
RETURNS TABLE(id uuid,password_hash text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
  SELECT u.id,u.password_hash FROM public.users u JOIN public.staff_profiles p ON p.user_id=u.id
  WHERE lower(btrim(u.email))=email_input AND u.user_type='STAFF'
    AND u.account_status='ACTIVE' AND u.deleted_at IS NULL
    AND NOT EXISTS (SELECT FROM public.roles r WHERE r.id=p.role_id AND r.code IN ('ADMIN','SUPER_ADMIN','SYSTEM_ADMIN'))
$$;
CREATE FUNCTION public.fitpod_staff_credential_matches(subject_id uuid, expected_hash text)
RETURNS boolean LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
  SELECT EXISTS (SELECT FROM public.users WHERE id=subject_id AND password_hash=expected_hash)
$$;
CREATE FUNCTION public.revoke_staff_portal_sessions_on_account_change()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF NEW.password_hash IS DISTINCT FROM OLD.password_hash THEN
    UPDATE public.staff_portal_sessions SET revoked_at=clock_timestamp() WHERE user_id=NEW.id AND revoked_at IS NULL;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER staff_portal_account_change AFTER UPDATE OF password_hash ON public.users
FOR EACH ROW EXECUTE FUNCTION public.revoke_staff_portal_sessions_on_account_change();

REVOKE ALL ON FUNCTION public.fitpod_staff_login_credential(text),public.fitpod_staff_credential_matches(uuid,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.fitpod_staff_login_credential(text),public.fitpod_staff_credential_matches(uuid,text) TO fitpod_staff_runtime;
GRANT SELECT (id,name,email,user_type,account_status,deleted_at,updated_at), UPDATE (password_hash,updated_at)
  ON public.users TO fitpod_staff_runtime;
GRANT SELECT, UPDATE (phone) ON public.staff_profiles TO fitpod_staff_runtime;
GRANT SELECT ON public.roles, public.staff_roles, public.permissions, public.role_permissions, public.fitpod_staff_activation TO fitpod_staff_runtime;
GRANT SELECT, INSERT, UPDATE ON public.staff_portal_sessions TO fitpod_staff_runtime;
GRANT SELECT, DELETE ON public.staff_initial_credentials TO fitpod_staff_runtime;
GRANT INSERT ON public.staff_management_audit TO fitpod_staff_runtime;
