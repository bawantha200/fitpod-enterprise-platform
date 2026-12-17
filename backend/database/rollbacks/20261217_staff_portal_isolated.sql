BEGIN;
SET LOCAL lock_timeout = '5s';
DO $$
BEGIN
  IF current_setting('fitpod.staff_portal_fixture', true) IS DISTINCT FROM 'verified'
     OR inet_server_addr() IS DISTINCT FROM '127.0.0.1'::inet
     OR current_user <> 'fitpod_fixture' THEN
    RAISE EXCEPTION 'Refusing Staff Portal rollback outside the verified disposable fixture';
  END IF;
END $$;
LOCK TABLE public.staff_portal_sessions, public.staff_menu_availability_audit IN ACCESS EXCLUSIVE MODE;
DO $$
BEGIN
  IF EXISTS (SELECT FROM public.staff_menu_availability_audit)
    OR EXISTS (SELECT FROM public.staff_portal_sessions WHERE revoked_at IS NULL
      AND least(last_activity_at + interval '30 minutes', created_at + interval '12 hours') > clock_timestamp()) THEN
    RAISE EXCEPTION 'Staff Portal rollback requires terminated sessions and an empty audit trail';
  END IF;
END $$;
DROP TRIGGER staff_portal_account_change ON public.users;
DROP FUNCTION public.revoke_staff_portal_sessions_on_account_change();
DROP TABLE public.staff_portal_sessions, public.staff_menu_availability_audit;
COMMIT;
