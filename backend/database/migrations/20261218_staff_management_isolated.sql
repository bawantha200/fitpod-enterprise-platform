BEGIN;
SET LOCAL lock_timeout = '5s';
DO $$
BEGIN
  IF current_setting('fitpod.staff_portal_fixture', true) IS DISTINCT FROM 'verified'
    OR inet_server_addr() IS DISTINCT FROM '127.0.0.1'::inet OR current_user <> 'fitpod_fixture' THEN
    RAISE EXCEPTION 'Staff management DDL requires the verified disposable fixture';
  END IF;
END $$;

ALTER TABLE public.roles ADD COLUMN display_name varchar(120);
ALTER TABLE public.roles DROP CONSTRAINT IF EXISTS roles_name_check;
ALTER TABLE public.roles ALTER COLUMN name TYPE varchar(63);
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

CREATE FUNCTION public.staff_management_eligible_admin() RETURNS boolean
LANGUAGE sql VOLATILE SET search_path = pg_catalog, public AS $$
  SELECT EXISTS (
    SELECT FROM public.users u JOIN public.staff_profiles p ON p.user_id=u.id
    JOIN public.roles r ON r.id=p.role_id
    WHERE u.user_type='STAFF' AND u.account_status='ACTIVE' AND u.deleted_at IS NULL
      AND r.name='ADMIN' AND r.code='ADMIN' AND r.is_active AND r.is_system)
$$;

CREATE FUNCTION public.staff_management_admin_lock() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
BEGIN
  PERFORM pg_advisory_xact_lock(46190, 1);
  -- Change a common row too, so stale repeatable-read transactions fail serialization.
  UPDATE public.staff_management_admin_guard SET generation=generation+1 WHERE singleton;
  IF NOT FOUND THEN RAISE EXCEPTION 'Admin invariant guard is unavailable'; END IF;
  RETURN NULL;
END $$;

CREATE FUNCTION public.staff_management_require_admin() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
BEGIN
  IF NOT public.staff_management_eligible_admin() THEN
    RAISE EXCEPTION 'At least one eligible Admin is required' USING ERRCODE='23514';
  END IF;
  RETURN NULL;
END $$;

DO $$
BEGIN
  IF NOT public.staff_management_eligible_admin() THEN
    RAISE EXCEPTION 'An eligible legacy Admin is required before applying Staff management';
  END IF;
END $$;

CREATE TRIGGER staff_management_admin_lock BEFORE UPDATE OF user_type,account_status,deleted_at OR DELETE
ON public.users FOR EACH STATEMENT EXECUTE FUNCTION public.staff_management_admin_lock();
CREATE TRIGGER staff_management_require_admin AFTER UPDATE OF user_type,account_status,deleted_at OR DELETE
ON public.users FOR EACH STATEMENT EXECUTE FUNCTION public.staff_management_require_admin();
CREATE TRIGGER staff_management_admin_lock BEFORE UPDATE OF role_id,user_id OR DELETE
ON public.staff_profiles FOR EACH STATEMENT EXECUTE FUNCTION public.staff_management_admin_lock();
CREATE TRIGGER staff_management_require_admin AFTER UPDATE OF role_id,user_id OR DELETE
ON public.staff_profiles FOR EACH STATEMENT EXECUTE FUNCTION public.staff_management_require_admin();
CREATE TRIGGER staff_management_admin_lock BEFORE UPDATE OF name,code,is_active,is_system OR DELETE
ON public.roles FOR EACH STATEMENT EXECUTE FUNCTION public.staff_management_admin_lock();
CREATE TRIGGER staff_management_require_admin AFTER UPDATE OF name,code,is_active,is_system OR DELETE
ON public.roles FOR EACH STATEMENT EXECUTE FUNCTION public.staff_management_require_admin();

REVOKE ALL ON public.staff_initial_credentials,public.staff_management_audit,public.staff_management_admin_guard FROM PUBLIC;
COMMIT;
