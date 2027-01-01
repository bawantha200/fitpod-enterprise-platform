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
      AND current_setting('fitpod.team_integration_approval', true) IS NOT DISTINCT FROM 'apply-chatbot-authorization')
  ) THEN
    RAISE EXCEPTION 'Wrong database, migration principal or approval';
  END IF;
END
$guard$;

LOCK TABLE public.chatbot_knowledge_entries IN ACCESS EXCLUSIVE MODE;

DO $reconcile$
DECLARE
  existing_columns integer;
  existing_check text;
  legacy_check constant text := $definition$CHECK ((((external_ai_approved_version IS NULL) AND (external_ai_approved_by IS NULL) AND (external_ai_approved_at IS NULL)) OR ((external_ai_approved_version IS NOT NULL) AND (external_ai_approved_by IS NOT NULL) AND (external_ai_approved_at IS NOT NULL) AND (published_version IS NOT NULL) AND (external_ai_approved_version = published_version) AND ((published_access_level)::text = 'PUBLIC'::text))))$definition$;
  strict_check constant text := replace(legacy_check,
    'AND ((published_access_level)::text', 'AND (published_access_level IS NOT NULL) AND ((published_access_level)::text');
BEGIN
  SELECT count(*) INTO existing_columns
    FROM pg_attribute
    WHERE attrelid = 'public.chatbot_knowledge_entries'::regclass AND NOT attisdropped
      AND attname IN ('external_ai_approved_version', 'external_ai_approved_by', 'external_ai_approved_at');

  IF existing_columns = 0 THEN
    ALTER TABLE public.chatbot_knowledge_entries
      ADD COLUMN external_ai_approved_version integer,
      ADD COLUMN external_ai_approved_by uuid,
      ADD COLUMN external_ai_approved_at timestamptz;
  ELSIF existing_columns <> 3 OR EXISTS (
    SELECT FROM pg_attribute
    WHERE attrelid = 'public.chatbot_knowledge_entries'::regclass AND NOT attisdropped
      AND attname IN ('external_ai_approved_version', 'external_ai_approved_by', 'external_ai_approved_at')
      AND (attnotnull OR atthasdef OR atttypmod <> -1 OR attidentity <> '' OR attgenerated <> ''
        OR atttypid <> CASE attname
          WHEN 'external_ai_approved_version' THEN 'integer'::regtype
          WHEN 'external_ai_approved_by' THEN 'uuid'::regtype
          ELSE 'timestamptz'::regtype
        END)
  ) THEN
    RAISE EXCEPTION 'External AI approval column definitions require review';
  END IF;

  IF EXISTS (
    SELECT FROM pg_attribute
    WHERE attrelid = 'public.chatbot_knowledge_entries'::regclass AND NOT attisdropped
      AND attname IN ('external_ai_approved_version', 'external_ai_approved_by', 'external_ai_approved_at')
      AND has_column_privilege('fitpod_shared_runtime', attrelid, attnum, 'SELECT,UPDATE,INSERT')
  ) THEN
    RAISE EXCEPTION 'Existing external AI approval runtime grants require review';
  END IF;

  SELECT CASE WHEN convalidated THEN pg_get_constraintdef(oid) ELSE '' END INTO existing_check
    FROM pg_constraint WHERE conrelid = 'public.chatbot_knowledge_entries'::regclass
      AND conname = 'chatbot_knowledge_entries_external_ai_approval_metadata';

  IF existing_check = legacy_check THEN
    ALTER TABLE public.chatbot_knowledge_entries
      DROP CONSTRAINT chatbot_knowledge_entries_external_ai_approval_metadata;
  ELSIF existing_check IS NOT NULL AND existing_check <> strict_check THEN
    RAISE EXCEPTION 'Unexpected external AI approval constraint';
  END IF;

  IF existing_check IS DISTINCT FROM strict_check THEN
    -- Validation fails the transaction if an existing approval is inconsistent.
    ALTER TABLE public.chatbot_knowledge_entries
      ADD CONSTRAINT chatbot_knowledge_entries_external_ai_approval_metadata CHECK (
        (external_ai_approved_version IS NULL AND external_ai_approved_by IS NULL AND external_ai_approved_at IS NULL)
        OR (external_ai_approved_version IS NOT NULL AND external_ai_approved_by IS NOT NULL
          AND external_ai_approved_at IS NOT NULL AND published_version IS NOT NULL
          AND external_ai_approved_version = published_version
          AND published_access_level IS NOT NULL AND published_access_level = 'PUBLIC')
      );
  END IF;
END
$reconcile$;

GRANT SELECT (external_ai_approved_version, external_ai_approved_by, external_ai_approved_at),
      UPDATE (external_ai_approved_version, external_ai_approved_by, external_ai_approved_at)
  ON public.chatbot_knowledge_entries TO fitpod_shared_runtime;

COMMIT;
