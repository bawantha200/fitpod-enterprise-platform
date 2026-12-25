BEGIN;

CREATE TABLE IF NOT EXISTS public.chatbot_settings (
  singleton_id smallint PRIMARY KEY DEFAULT 1 CHECK (singleton_id = 1),
  enabled boolean NOT NULL DEFAULT false,
  welcome_message varchar(500) NOT NULL DEFAULT 'Welcome to FitPod support.',
  suggested_questions jsonb NOT NULL DEFAULT '[]'::jsonb,
  fallback_message varchar(500) NOT NULL DEFAULT 'I could not find enough approved information to answer that. Please contact FitPod support.',
  sign_in_guidance varchar(300) NOT NULL DEFAULT 'Please sign in to your FitPod account to receive further assistance with this topic.',
  support_contact jsonb NOT NULL DEFAULT '{}'::jsonb,
  row_version integer NOT NULL DEFAULT 1 CHECK (row_version >= 1),
  updated_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chatbot_settings_suggested_questions_array CHECK (jsonb_typeof(suggested_questions) = 'array'),
  CONSTRAINT chatbot_settings_support_contact_object CHECK (jsonb_typeof(support_contact) = 'object'),
  CONSTRAINT chatbot_settings_questions_count CHECK (jsonb_array_length(suggested_questions) <= 8)
);

CREATE TABLE IF NOT EXISTS public.chatbot_knowledge_categories (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  category_key varchar(64) NOT NULL UNIQUE,
  display_name varchar(120) NOT NULL,
  is_active boolean NOT NULL DEFAULT true,
  row_version integer NOT NULL DEFAULT 1 CHECK (row_version >= 1),
  created_by uuid,
  updated_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chatbot_knowledge_categories_key_format CHECK (category_key ~ '^[a-z0-9][a-z0-9_-]{0,63}$'),
  CONSTRAINT chatbot_knowledge_categories_display_name_nonempty CHECK (length(btrim(display_name)) > 0)
);

CREATE TABLE IF NOT EXISTS public.chatbot_knowledge_entries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  draft_category_id uuid NOT NULL REFERENCES public.chatbot_knowledge_categories(id) ON DELETE RESTRICT,
  published_category_id uuid REFERENCES public.chatbot_knowledge_categories(id) ON DELETE RESTRICT,
  draft_question varchar(300) NOT NULL,
  draft_answer varchar(4000) NOT NULL,
  draft_keywords text[] NOT NULL DEFAULT ARRAY[]::text[],
  draft_aliases text[] NOT NULL DEFAULT ARRAY[]::text[],
  draft_access_level varchar(32) NOT NULL DEFAULT 'PUBLIC',
  draft_source_module varchar(16) NOT NULL DEFAULT 'M06',
  draft_source_reference varchar(200),
  draft_expires_at timestamptz,
  draft_is_active boolean NOT NULL DEFAULT true,
  published_question varchar(300),
  published_answer varchar(4000),
  published_search_text text NOT NULL DEFAULT '',
  published_keywords text[] NOT NULL DEFAULT ARRAY[]::text[],
  published_aliases text[] NOT NULL DEFAULT ARRAY[]::text[],
  published_access_level varchar(32),
  published_source_module varchar(16),
  published_source_reference varchar(200),
  published_expires_at timestamptz,
  published_is_active boolean NOT NULL DEFAULT false,
  draft_version integer NOT NULL DEFAULT 1,
  approved_draft_version integer,
  published_version integer,
  row_version integer NOT NULL DEFAULT 1,
  approved_by uuid,
  approved_at timestamptz,
  published_approved_by uuid,
  published_approved_at timestamptz,
  published_by uuid,
  published_at timestamptz,
  created_by uuid,
  updated_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chatbot_knowledge_entries_draft_version CHECK (draft_version >= 1),
  CONSTRAINT chatbot_knowledge_entries_row_version CHECK (row_version >= 1),
  CONSTRAINT chatbot_knowledge_entries_published_version CHECK (published_version IS NULL OR (published_version >= 1 AND published_version <= draft_version)),
  CONSTRAINT chatbot_knowledge_entries_approved_version CHECK (approved_draft_version IS NULL OR approved_draft_version = draft_version),
  CONSTRAINT chatbot_knowledge_entries_draft_access CHECK (draft_access_level IN ('PUBLIC', 'AUTHENTICATED_CUSTOMER')),
  CONSTRAINT chatbot_knowledge_entries_published_access CHECK (published_access_level IS NULL OR published_access_level IN ('PUBLIC', 'AUTHENTICATED_CUSTOMER')),
  CONSTRAINT chatbot_knowledge_entries_source_module CHECK (draft_source_module IN ('M01', 'M02', 'M03', 'M04', 'M06')),
  CONSTRAINT chatbot_knowledge_entries_published_source_module CHECK (published_source_module IS NULL OR published_source_module IN ('M01', 'M02', 'M03', 'M04', 'M06')),
  CONSTRAINT chatbot_knowledge_entries_text_lengths CHECK (
    length(btrim(draft_question)) BETWEEN 1 AND 300 AND length(btrim(draft_answer)) BETWEEN 1 AND 4000
    AND (published_question IS NULL OR length(btrim(published_question)) BETWEEN 1 AND 300)
    AND (published_answer IS NULL OR length(btrim(published_answer)) BETWEEN 1 AND 4000)
  ),
  CONSTRAINT chatbot_knowledge_entries_keyword_bounds CHECK (
    cardinality(draft_keywords) <= 20 AND cardinality(draft_aliases) <= 20
    AND cardinality(published_keywords) <= 20 AND cardinality(published_aliases) <= 20
    AND array_position(draft_keywords || draft_aliases || published_keywords || published_aliases, NULL) IS NULL
    AND length(array_to_string(draft_keywords || draft_aliases || published_keywords || published_aliases, ' ')) <= 9679
  ),
  CONSTRAINT chatbot_knowledge_entries_publication_metadata CHECK (
    (published_version IS NULL AND published_question IS NULL AND published_answer IS NULL
      AND published_search_text = ''
      AND published_category_id IS NULL AND published_access_level IS NULL
      AND published_source_module IS NULL AND published_source_reference IS NULL
      AND published_expires_at IS NULL AND published_is_active = false
      AND cardinality(published_keywords) = 0 AND cardinality(published_aliases) = 0
      AND published_by IS NULL AND published_at IS NULL
      AND published_approved_by IS NULL AND published_approved_at IS NULL)
    OR (published_version IS NOT NULL AND published_version >= 1
      AND published_question IS NOT NULL AND published_answer IS NOT NULL
      AND length(btrim(published_search_text)) > 0
      AND published_category_id IS NOT NULL AND published_access_level IS NOT NULL
      AND published_source_module IS NOT NULL
      AND published_by IS NOT NULL AND published_at IS NOT NULL
      AND published_approved_by IS NOT NULL AND published_approved_at IS NOT NULL)
  ),
  CONSTRAINT chatbot_knowledge_entries_approval_metadata CHECK (
    (approved_draft_version IS NULL AND approved_by IS NULL AND approved_at IS NULL)
    OR (approved_draft_version IS NOT NULL AND approved_by IS NOT NULL AND approved_at IS NOT NULL)
  )
);

CREATE INDEX IF NOT EXISTS chatbot_knowledge_entries_published_category_idx
  ON public.chatbot_knowledge_entries (published_category_id)
  WHERE published_version IS NOT NULL AND published_is_active = true;

CREATE INDEX IF NOT EXISTS chatbot_knowledge_entries_published_access_expiry_idx
  ON public.chatbot_knowledge_entries (published_access_level, published_expires_at)
  WHERE published_version IS NOT NULL AND published_is_active = true;

CREATE INDEX IF NOT EXISTS chatbot_knowledge_entries_published_search_idx
  ON public.chatbot_knowledge_entries USING gin (
    to_tsvector('english'::regconfig, published_search_text)
  )
  WHERE published_version IS NOT NULL AND published_is_active = true;

COMMIT;
