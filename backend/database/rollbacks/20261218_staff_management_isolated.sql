BEGIN;
SET LOCAL lock_timeout = '5s';
DO $$
BEGIN
  IF current_setting('fitpod.staff_portal_fixture', true) IS DISTINCT FROM 'verified'
    OR inet_server_addr() IS DISTINCT FROM '127.0.0.1'::inet OR current_user <> 'fitpod_fixture' THEN
    RAISE EXCEPTION 'Staff management rollback requires the verified disposable fixture';
  END IF;
END $$;
LOCK TABLE public.users, public.staff_profiles, public.roles, public.staff_roles, public.permissions,
  public.role_permissions, public.staff_initial_credentials, public.staff_management_audit IN ACCESS EXCLUSIVE MODE;
DO $$
BEGIN
  IF EXISTS (SELECT FROM public.staff_initial_credentials) OR EXISTS (SELECT FROM public.staff_management_audit)
    OR EXISTS (SELECT FROM public.staff_profiles WHERE role_id IS NULL)
    OR EXISTS (SELECT FROM public.roles WHERE name NOT IN ('ADMIN','CAFE_STAFF') OR display_name IS NOT NULL)
    OR EXISTS (SELECT FROM public.staff_roles sr JOIN public.staff_profiles p ON p.id=sr.staff_profile_id
      WHERE sr.role_id IS DISTINCT FROM p.role_id) THEN
    RAISE EXCEPTION 'Staff management data or authorization changes require a reviewed recovery';
  END IF;
END $$;
DROP TRIGGER staff_management_admin_lock ON public.users;
DROP TRIGGER staff_management_require_admin ON public.users;
DROP TRIGGER staff_management_admin_lock ON public.staff_profiles;
DROP TRIGGER staff_management_require_admin ON public.staff_profiles;
DROP TRIGGER staff_management_admin_lock ON public.roles;
DROP TRIGGER staff_management_require_admin ON public.roles;
DROP FUNCTION public.staff_management_admin_lock(),public.staff_management_require_admin(),public.staff_management_eligible_admin();
ALTER TABLE public.staff_profiles ALTER COLUMN role_id SET NOT NULL;
ALTER TABLE public.roles DROP CONSTRAINT roles_legacy_names_check, DROP COLUMN display_name;
ALTER TABLE public.roles ALTER COLUMN name TYPE varchar(30);
ALTER TABLE public.roles ADD CONSTRAINT roles_name_check CHECK (name IN ('ADMIN','CAFE_STAFF'));
DROP TABLE public.staff_initial_credentials, public.staff_management_audit, public.staff_management_admin_guard;
COMMIT;
