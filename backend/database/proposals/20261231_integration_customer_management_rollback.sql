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
      AND current_setting('fitpod.team_integration_approval', true) IS NOT DISTINCT FROM 'rollback-customer-management')
  ) THEN
    RAISE EXCEPTION 'Wrong database, migration principal or approval';
  END IF;
END
$guard$;

-- Clear both allowlists and retire the integrated app before applying.
-- Retain the recovery schema, session versions, account states and audit records.
DROP TRIGGER fitpod_customer_management_clear_recovery ON public.users;
DROP FUNCTION public.fitpod_customer_management_clear_recovery();
REVOKE SELECT (customer_password_confirmed, customer_session_version),
       UPDATE (customer_session_version) ON public.users FROM fitpod_shared_runtime;
DROP VIEW public.fitpod_customer_management_audit_read;

COMMIT;
