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
      AND current_setting('fitpod.team_integration_approval', true) IS NOT DISTINCT FROM 'apply-chatbot-authorization')
  ) THEN
    RAISE EXCEPTION 'Wrong database, migration principal or approval';
  END IF;
END
$guard$;

ALTER TABLE public.chatbot_knowledge_entries
  ADD COLUMN external_ai_approved_version integer,
  ADD COLUMN external_ai_approved_by uuid,
  ADD COLUMN external_ai_approved_at timestamptz,
  ADD CONSTRAINT chatbot_knowledge_entries_external_ai_approval_metadata CHECK (
    (external_ai_approved_version IS NULL AND external_ai_approved_by IS NULL AND external_ai_approved_at IS NULL)
    OR (external_ai_approved_version IS NOT NULL AND external_ai_approved_by IS NOT NULL
      AND external_ai_approved_at IS NOT NULL AND published_version IS NOT NULL
      AND external_ai_approved_version = published_version
      AND published_access_level IS NOT NULL AND published_access_level = 'PUBLIC')
  );

GRANT SELECT (external_ai_approved_version, external_ai_approved_by, external_ai_approved_at),
      UPDATE (external_ai_approved_version, external_ai_approved_by, external_ai_approved_at)
  ON public.chatbot_knowledge_entries TO fitpod_shared_runtime;

COMMIT;
