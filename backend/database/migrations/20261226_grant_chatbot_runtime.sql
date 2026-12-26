BEGIN;

-- Prerequisite: fitpod_shared_runtime must already exist. This migration does
-- not create roles, change memberships, or broaden any table-level privilege.
DO $migration$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'fitpod_shared_runtime') THEN
    RAISE EXCEPTION 'Required restricted role fitpod_shared_runtime does not exist';
  END IF;
END
$migration$;

GRANT SELECT (
  singleton_id, enabled, display_name, launcher_text, subtitle,
  welcome_message, suggested_questions, fallback_message,
  sign_in_guidance, support_contact, row_version
) ON public.chatbot_settings TO fitpod_shared_runtime;
GRANT INSERT (
  singleton_id, enabled, display_name, launcher_text, subtitle,
  welcome_message, suggested_questions, fallback_message,
  sign_in_guidance, support_contact, updated_by
) ON public.chatbot_settings TO fitpod_shared_runtime;
GRANT UPDATE (
  enabled, display_name, launcher_text, subtitle, welcome_message,
  suggested_questions, fallback_message, sign_in_guidance, support_contact,
  row_version, updated_by, updated_at
) ON public.chatbot_settings TO fitpod_shared_runtime;

GRANT SELECT (
  id, category_key, display_name, is_active, row_version,
  created_by, updated_by, created_at, updated_at
) ON public.chatbot_knowledge_categories TO fitpod_shared_runtime;
GRANT INSERT (
  category_key, display_name, created_by, updated_by
) ON public.chatbot_knowledge_categories TO fitpod_shared_runtime;
GRANT UPDATE (
  display_name, is_active, row_version, updated_by, updated_at
) ON public.chatbot_knowledge_categories TO fitpod_shared_runtime;

-- The Admin repository intentionally uses e.* for getById, so the reviewed
-- SELECT surface is the complete chatbot entry projection. Writes below are
-- limited to columns mutated by draft, approval, publication and activation.
GRANT SELECT (
  id, draft_category_id, published_category_id,
  draft_question, draft_answer, draft_keywords, draft_aliases,
  draft_access_level, draft_source_module, draft_source_reference,
  draft_expires_at, draft_is_active,
  published_question, published_answer, published_search_text,
  published_keywords, published_aliases, published_access_level,
  published_source_module, published_source_reference, published_expires_at,
  published_is_active, draft_version, approved_draft_version,
  published_version, row_version, approved_by, approved_at,
  published_approved_by, published_approved_at, published_by, published_at,
  created_by, updated_by, created_at, updated_at
) ON public.chatbot_knowledge_entries TO fitpod_shared_runtime;
GRANT INSERT (
  draft_category_id, draft_question, draft_answer, draft_keywords,
  draft_aliases, draft_access_level, draft_source_module,
  draft_source_reference, draft_expires_at, draft_is_active,
  created_by, updated_by
) ON public.chatbot_knowledge_entries TO fitpod_shared_runtime;
GRANT UPDATE (
  draft_category_id, draft_question, draft_answer, draft_keywords,
  draft_aliases, draft_access_level, draft_source_module,
  draft_source_reference, draft_expires_at, draft_is_active, draft_version,
  approved_draft_version, approved_by, approved_at,
  published_category_id, published_question, published_answer,
  published_search_text, published_keywords, published_aliases,
  published_access_level, published_source_module, published_source_reference,
  published_expires_at, published_is_active, published_version,
  published_approved_by, published_approved_at, published_by, published_at,
  row_version, updated_by, updated_at
) ON public.chatbot_knowledge_entries TO fitpod_shared_runtime;

COMMIT;
