BEGIN;

CREATE TABLE IF NOT EXISTS public.website_contents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  content_key varchar(32) NOT NULL UNIQUE,
  draft_content jsonb NOT NULL,
  published_content jsonb,
  version integer NOT NULL DEFAULT 1,
  published_version integer,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now(),
  published_at timestamp with time zone,
  CONSTRAINT website_contents_phase03_target_key_check
    CHECK (content_key IN (
      'home', 'about', 'our-pod', 'services', 'cafe', 'faq', 'contact',
      'shared-header', 'shared-footer'
    )),
  CONSTRAINT website_contents_phase03_version_check
    CHECK (version >= 1),
  CONSTRAINT website_contents_phase03_draft_structure_check
    CHECK (
      jsonb_typeof(draft_content) = 'object'
      AND draft_content ? 'sections'
      AND jsonb_typeof(draft_content->'sections') = 'object'
      AND CASE
        WHEN content_key = 'home'
          THEN COALESCE(draft_content->>'pageId' = 'home', false)
        ELSE COALESCE(draft_content->>'contentId' = content_key, false)
      END
    ),
  CONSTRAINT website_contents_phase03_published_structure_check
    CHECK (
      published_content IS NULL
      OR (
        jsonb_typeof(published_content) = 'object'
        AND published_content ? 'sections'
        AND jsonb_typeof(published_content->'sections') = 'object'
        AND CASE
          WHEN content_key = 'home'
            THEN COALESCE(published_content->>'pageId' = 'home', false)
          ELSE COALESCE(published_content->>'contentId' = content_key, false)
        END
      )
    ),
  CONSTRAINT website_contents_phase03_publication_metadata_check
    CHECK (
      (
        published_content IS NULL
        AND published_version IS NULL
        AND published_at IS NULL
      )
      OR (
        published_content IS NOT NULL
        AND published_version IS NOT NULL
        AND published_version BETWEEN 1 AND version
        AND published_at IS NOT NULL
      )
    )
);

DO $$
DECLARE
  actual_column_count integer;
BEGIN
  IF NOT EXISTS (
    SELECT 1
      FROM pg_class c
      JOIN pg_namespace n ON n.oid = c.relnamespace
     WHERE n.nspname = 'public'
       AND c.relname = 'website_contents'
       AND c.relkind = 'r'
  ) THEN
    RAISE EXCEPTION 'website_contents is not a regular table in schema public';
  END IF;

  SELECT count(*) INTO actual_column_count
    FROM information_schema.columns
   WHERE table_schema = 'public' AND table_name = 'website_contents';

  IF actual_column_count <> 9
    OR NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='website_contents' AND column_name='id' AND data_type='uuid' AND is_nullable='NO' AND column_default LIKE '%gen_random_uuid%')
    OR NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='website_contents' AND column_name='content_key' AND data_type='character varying' AND character_maximum_length=32 AND is_nullable='NO')
    OR NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='website_contents' AND column_name='draft_content' AND data_type='jsonb' AND is_nullable='NO')
    OR NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='website_contents' AND column_name='published_content' AND data_type='jsonb' AND is_nullable='YES')
    OR NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='website_contents' AND column_name='version' AND data_type='integer' AND is_nullable='NO' AND column_default='1')
    OR NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='website_contents' AND column_name='published_version' AND data_type='integer' AND is_nullable='YES')
    OR NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='website_contents' AND column_name='created_at' AND data_type='timestamp with time zone' AND is_nullable='NO' AND column_default LIKE '%now()%')
    OR NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='website_contents' AND column_name='updated_at' AND data_type='timestamp with time zone' AND is_nullable='NO' AND column_default LIKE '%now()%')
    OR NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='website_contents' AND column_name='published_at' AND data_type='timestamp with time zone' AND is_nullable='YES') THEN
    RAISE EXCEPTION 'Existing website_contents schema is incompatible; inspect it manually before applying this migration';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint c
    JOIN pg_class t ON t.oid = c.conrelid
    JOIN pg_namespace n ON n.oid = t.relnamespace
    JOIN pg_attribute a ON a.attrelid = t.oid AND a.attname = 'id'
   WHERE n.nspname='public' AND t.relname='website_contents'
     AND c.contype='p' AND c.conkey = ARRAY[a.attnum]::smallint[]
  ) OR NOT EXISTS (
    SELECT 1 FROM pg_constraint c
    JOIN pg_class t ON t.oid = c.conrelid
    JOIN pg_namespace n ON n.oid = t.relnamespace
    JOIN pg_attribute a ON a.attrelid = t.oid AND a.attname = 'content_key'
   WHERE n.nspname='public' AND t.relname='website_contents'
     AND c.contype='u' AND c.conkey = ARRAY[a.attnum]::smallint[]
  ) THEN
    RAISE EXCEPTION 'Existing website_contents table must have a primary key on id and a unique constraint on content_key';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.website_contents'::regclass AND conname='website_contents_phase03_target_key_check') THEN
    ALTER TABLE public.website_contents ADD CONSTRAINT website_contents_phase03_target_key_check
      CHECK (content_key IN ('home', 'about', 'our-pod', 'services', 'cafe', 'faq', 'contact', 'shared-header', 'shared-footer'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.website_contents'::regclass AND conname='website_contents_phase03_version_check') THEN
    ALTER TABLE public.website_contents ADD CONSTRAINT website_contents_phase03_version_check CHECK (version >= 1);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.website_contents'::regclass AND conname='website_contents_phase03_draft_structure_check') THEN
    ALTER TABLE public.website_contents ADD CONSTRAINT website_contents_phase03_draft_structure_check
      CHECK (
        jsonb_typeof(draft_content) = 'object'
        AND draft_content ? 'sections'
        AND jsonb_typeof(draft_content->'sections') = 'object'
        AND CASE WHEN content_key='home'
          THEN COALESCE(draft_content->>'pageId'='home', false)
          ELSE COALESCE(draft_content->>'contentId'=content_key, false)
        END
      );
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.website_contents'::regclass AND conname='website_contents_phase03_published_structure_check') THEN
    ALTER TABLE public.website_contents ADD CONSTRAINT website_contents_phase03_published_structure_check
      CHECK (
        published_content IS NULL
        OR (
          jsonb_typeof(published_content) = 'object'
          AND published_content ? 'sections'
          AND jsonb_typeof(published_content->'sections') = 'object'
          AND CASE WHEN content_key='home'
            THEN COALESCE(published_content->>'pageId'='home', false)
            ELSE COALESCE(published_content->>'contentId'=content_key, false)
          END
        )
      );
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.website_contents'::regclass AND conname='website_contents_phase03_publication_metadata_check') THEN
    ALTER TABLE public.website_contents ADD CONSTRAINT website_contents_phase03_publication_metadata_check
      CHECK (
        (published_content IS NULL AND published_version IS NULL AND published_at IS NULL)
        OR (published_content IS NOT NULL AND published_version IS NOT NULL AND published_version BETWEEN 1 AND version AND published_at IS NOT NULL)
      );
  END IF;
END $$;

COMMIT;
