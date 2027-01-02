BEGIN;
SET LOCAL lock_timeout = '4s';
SET LOCAL statement_timeout = '30s';

DO $guard$
BEGIN
  IF NOT (
    (current_database() = 'postgres' AND current_user = 'fitpod_fixture'
      AND session_user = current_user AND inet_server_addr() IS NOT DISTINCT FROM '127.0.0.1'::inet
      AND current_setting('data_directory') LIKE '%fitpod-staff-session-test-%')
    OR (current_database() = 'fitpod_db' AND current_user = 'neondb_owner'
      AND session_user = current_user
      AND current_setting('neon.branch_id', true) IS NOT DISTINCT FROM 'br-green-sunset-ao1gag58'
      AND current_setting('fitpod.team_integration_approval', true) IS NOT DISTINCT FROM 'rollback-chatbot-authorization')
  ) THEN
    RAISE EXCEPTION 'Wrong database, migration principal or approval';
  END IF;
END
$guard$;

-- Revert the app and turn off live inference before removing runtime access.
-- Retain the columns, approval metadata and validated constraint for both installation paths.
REVOKE SELECT (external_ai_approved_version, external_ai_approved_by, external_ai_approved_at),
       UPDATE (external_ai_approved_version, external_ai_approved_by, external_ai_approved_at)
  ON public.chatbot_knowledge_entries FROM fitpod_shared_runtime;

COMMIT;
