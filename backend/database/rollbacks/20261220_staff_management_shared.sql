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

LOCK TABLE public.roles,public.staff_profiles,public.users,public.staff_roles,public.role_permissions,
  public.staff_initial_credentials,public.staff_management_audit,public.staff_management_admin_guard,
  public.fitpod_staff_activation,public.fitpod_staff_schema_history IN ACCESS EXCLUSIVE MODE;
DO $$
BEGIN
  IF EXISTS (SELECT FROM public.fitpod_staff_activation WHERE staff_api OR expanded_authorization OR management_reads OR expanded_writers) THEN
    RAISE EXCEPTION 'Staff activation must be disabled';
  END IF;
  IF NOT EXISTS (SELECT FROM public.fitpod_staff_schema_history WHERE migration_id='staff_management_shared' AND rolled_back_at IS NULL)
     OR EXISTS (SELECT FROM public.fitpod_staff_schema_history WHERE migration_id='staff_catalogue_shared' AND rolled_back_at IS NULL)
     OR EXISTS (SELECT FROM public.staff_initial_credentials) OR EXISTS (SELECT FROM public.staff_management_audit)
     OR EXISTS (SELECT FROM public.staff_profiles WHERE role_id IS NULL)
     OR EXISTS (SELECT FROM public.roles WHERE name NOT IN ('ADMIN','CAFE_STAFF') OR display_name IS NOT NULL)
     OR EXISTS (SELECT FROM public.staff_roles sr JOIN public.staff_profiles p ON p.id=sr.staff_profile_id
       WHERE sr.role_id IS DISTINCT FROM p.role_id) THEN
    RAISE EXCEPTION 'Expanded account, role, or audit evidence requires a reviewed recovery';
  END IF;
END $$;
DROP TRIGGER staff_management_guard_anchor ON public.users;
DROP TRIGGER staff_management_guard_anchor ON public.staff_profiles;
DROP TRIGGER staff_management_guard_anchor ON public.roles;
DROP TRIGGER fitpod_staff_runtime_write_scope ON public.users;
DROP TRIGGER fitpod_staff_runtime_write_scope ON public.staff_profiles;
DROP TRIGGER fitpod_staff_runtime_write_scope ON public.roles;
DROP TRIGGER fitpod_staff_runtime_write_scope ON public.staff_roles;
DROP TRIGGER fitpod_staff_runtime_write_scope ON public.role_permissions;
DROP FUNCTION public.fitpod_staff_runtime_write_scope();
DROP FUNCTION public.staff_management_guard_anchor(),public.staff_management_eligible_admin(uuid);
REVOKE INSERT (name,email,password_hash,user_type,account_status), UPDATE (name,password_hash,account_status)
  ON public.users FROM fitpod_staff_runtime;
REVOKE INSERT (user_id,role_id,employee_code,phone,joined_date), UPDATE (joined_date)
  ON public.staff_profiles FROM fitpod_staff_runtime;
REVOKE INSERT (code,name,display_name,description), UPDATE (display_name,description,is_active,deactivated_at,updated_at)
  ON public.roles FROM fitpod_staff_runtime;
REVOKE INSERT, DELETE ON public.staff_roles,public.role_permissions FROM fitpod_staff_runtime;
ALTER TABLE public.staff_profiles ALTER COLUMN role_id SET NOT NULL;
ALTER TABLE public.roles DROP CONSTRAINT roles_legacy_names_check, DROP COLUMN display_name;
ALTER TABLE public.roles ALTER COLUMN name TYPE varchar(30);
ALTER TABLE public.roles ADD CONSTRAINT roles_name_check CHECK (name IN ('ADMIN','CAFE_STAFF'));
DROP TABLE public.staff_initial_credentials,public.staff_management_audit,public.staff_management_admin_guard;
UPDATE public.fitpod_staff_schema_history SET rolled_back_at=clock_timestamp(),
  rollback_sha256=current_setting('fitpod.shared_staff_sha256') WHERE migration_id='staff_management_shared';
COMMIT;
