BEGIN;
SET LOCAL lock_timeout = '4s';
SET LOCAL statement_timeout = '30s';

DO $guard$
BEGIN
  IF NOT (
    (current_database() = 'postgres' AND current_user = 'fitpod_fixture'
      AND session_user = current_user AND inet_server_addr() = '127.0.0.1'::inet)
    OR (current_database() = 'fitpod_db' AND current_user = 'neondb_owner'
      AND session_user = current_user
      AND current_setting('neon.branch_id', true) IS NOT DISTINCT FROM 'br-green-sunset-ao1gag58'
      AND current_setting('fitpod.team_integration_approval', true) IS NOT DISTINCT FROM 'apply-customer-management')
  ) THEN
    RAISE EXCEPTION 'Wrong database, migration principal or approval';
  END IF;
END
$guard$;

-- Apply the separately reviewed customer_password_recovery.sql schema first.
DO $preflight$
BEGIN
  IF to_regclass('public.customer_password_resets') IS NULL
    OR NOT EXISTS (SELECT FROM pg_attribute WHERE attrelid = 'public.users'::regclass
      AND attname = 'customer_session_version' AND atttypid = 'uuid'::regtype AND NOT attisdropped)
    OR NOT EXISTS (SELECT FROM pg_attribute WHERE attrelid = 'public.users'::regclass
      AND attname = 'customer_password_confirmed' AND atttypid = 'boolean'::regtype AND NOT attisdropped) THEN
    RAISE EXCEPTION 'Customer session and recovery schema prerequisite is missing';
  END IF;
  IF has_column_privilege('fitpod_shared_runtime', 'public.users', 'customer_password_confirmed', 'SELECT')
    OR has_column_privilege('fitpod_shared_runtime', 'public.users', 'customer_session_version', 'SELECT,UPDATE')
    OR has_any_column_privilege('fitpod_shared_runtime', 'public.staff_management_audit', 'SELECT,UPDATE')
    OR has_table_privilege('fitpod_shared_runtime', 'public.staff_management_audit', 'DELETE,TRUNCATE')
    OR has_table_privilege('fitpod_shared_runtime', 'public.customer_password_resets', 'DELETE') THEN
    RAISE EXCEPTION 'Review existing Customer Management grants before applying';
  END IF;
END
$preflight$;

CREATE VIEW public.fitpod_customer_management_audit_read WITH (security_barrier = true) AS
  SELECT a.id, a.actor_id, a.target_id, a.action, a.before_values->>'status' AS previous,
    a.after_values->>'status' AS status, a.after_values->>'reason' AS reason,
    a.occurred_at, a.correlation_id
  FROM public.staff_management_audit a
  JOIN public.users u ON u.id = a.target_id
  WHERE u.user_type = 'CUSTOMER' AND u.deleted_at IS NULL AND a.action = 'customer.status_changed';

REVOKE ALL ON public.fitpod_customer_management_audit_read FROM PUBLIC, fitpod_shared_runtime;
GRANT SELECT ON public.fitpod_customer_management_audit_read TO fitpod_shared_runtime;
GRANT SELECT (customer_password_confirmed, customer_session_version),
      UPDATE (customer_session_version) ON public.users TO fitpod_shared_runtime;

-- The role can invalidate recovery as part of a status transition without direct DELETE
-- rights on recovery records. An exception here rolls the entire status update back.
CREATE FUNCTION public.fitpod_customer_management_clear_recovery()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $routine$
BEGIN
  DELETE FROM public.customer_password_resets WHERE user_id = NEW.id;
  RETURN NEW;
END
$routine$;
REVOKE ALL ON FUNCTION public.fitpod_customer_management_clear_recovery() FROM PUBLIC, fitpod_shared_runtime;
CREATE TRIGGER fitpod_customer_management_clear_recovery
  AFTER UPDATE OF account_status, customer_session_version ON public.users
  FOR EACH ROW WHEN (NEW.user_type = 'CUSTOMER'
    AND OLD.account_status IS DISTINCT FROM NEW.account_status
    AND OLD.customer_session_version IS DISTINCT FROM NEW.customer_session_version)
  EXECUTE FUNCTION public.fitpod_customer_management_clear_recovery();

COMMIT;
