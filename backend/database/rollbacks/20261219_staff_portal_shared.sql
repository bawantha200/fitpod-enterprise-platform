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

LOCK TABLE public.users, public.staff_profiles, public.cafe_items, public.staff_portal_sessions,
  public.staff_menu_availability_audit, public.fitpod_staff_activation, public.fitpod_staff_schema_history IN ACCESS EXCLUSIVE MODE;
DO $$
BEGIN
  IF EXISTS (SELECT FROM public.fitpod_staff_activation WHERE staff_api OR expanded_authorization OR management_reads OR expanded_writers) THEN
    RAISE EXCEPTION 'Staff activation must be disabled';
  END IF;
  IF NOT EXISTS (SELECT FROM public.fitpod_staff_schema_history WHERE migration_id='staff_portal_shared' AND rolled_back_at IS NULL)
     OR EXISTS (SELECT FROM public.fitpod_staff_schema_history WHERE migration_id IN ('staff_management_shared','staff_catalogue_shared') AND rolled_back_at IS NULL)
     OR EXISTS (SELECT FROM public.staff_menu_availability_audit)
     OR EXISTS (SELECT FROM public.staff_portal_sessions WHERE revoked_at IS NULL
       AND least(last_activity_at+interval '30 minutes',created_at+interval '12 hours')>clock_timestamp()) THEN
    RAISE EXCEPTION 'Rollback requires an unused or retired portal and no dependent migration';
  END IF;
END $$;
DROP TRIGGER staff_portal_account_change ON public.users;
DROP FUNCTION public.revoke_staff_portal_sessions_on_account_change();
DROP FUNCTION public.fitpod_staff_login_credential(text),public.fitpod_staff_credential_matches(uuid,text);
DROP TABLE public.staff_portal_sessions, public.staff_menu_availability_audit, public.fitpod_staff_activation;
REVOKE SELECT ON public.roles,public.staff_roles,public.permissions,public.role_permissions,public.cafe_categories,public.cafe_items,
  public.fitpod_staff_schema_history FROM fitpod_staff_runtime;
REVOKE SELECT (id,name,email,user_type,account_status,deleted_at,updated_at), UPDATE (updated_at)
  ON public.users FROM fitpod_staff_runtime;
REVOKE SELECT (id,user_id,role_id,employee_code,phone,joined_date), UPDATE (phone)
  ON public.staff_profiles FROM fitpod_staff_runtime;
REVOKE UPDATE (is_available,updated_at) ON public.cafe_items FROM fitpod_staff_runtime;
REVOKE USAGE ON SCHEMA public FROM fitpod_staff_runtime;
UPDATE public.fitpod_staff_schema_history SET rolled_back_at=clock_timestamp(),
  rollback_sha256=current_setting('fitpod.shared_staff_sha256') WHERE migration_id='staff_portal_shared';
COMMIT;
