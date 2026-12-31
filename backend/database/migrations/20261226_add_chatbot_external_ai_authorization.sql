BEGIN;

ALTER TABLE public.chatbot_knowledge_entries
  ADD COLUMN external_ai_approved_version integer,
  ADD COLUMN external_ai_approved_by uuid,
  ADD COLUMN external_ai_approved_at timestamptz,
  ADD CONSTRAINT chatbot_knowledge_entries_external_ai_approval_metadata CHECK (
    (external_ai_approved_version IS NULL AND external_ai_approved_by IS NULL AND external_ai_approved_at IS NULL)
    OR (external_ai_approved_version IS NOT NULL AND external_ai_approved_by IS NOT NULL
      AND external_ai_approved_at IS NOT NULL AND published_version IS NOT NULL
      AND external_ai_approved_version = published_version
      AND published_access_level = 'PUBLIC')
  );

COMMIT;
