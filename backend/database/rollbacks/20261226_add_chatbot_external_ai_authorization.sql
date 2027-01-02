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
      AND current_setting('fitpod.team_integration_approval', true) IS NOT DISTINCT FROM 'rollback-chatbot-authorization')
  ) THEN
    RAISE EXCEPTION 'Wrong database, migration principal or approval';
  END IF;
END
$guard$;

-- Revert the app and ensure live inference is off before applying.
LOCK TABLE public.chatbot_knowledge_entries IN ACCESS EXCLUSIVE MODE;
DO $preflight$
BEGIN
  IF EXISTS (SELECT FROM public.chatbot_knowledge_entries
    WHERE external_ai_approved_version IS NOT NULL) THEN
    RAISE EXCEPTION 'Preserve the provider approval metadata before a schema rollback';
  END IF;
END
$preflight$;

ALTER TABLE public.chatbot_knowledge_entries
  DROP CONSTRAINT chatbot_knowledge_entries_external_ai_approval_metadata,
  DROP COLUMN external_ai_approved_version,
  DROP COLUMN external_ai_approved_by,
  DROP COLUMN external_ai_approved_at;

COMMIT;
