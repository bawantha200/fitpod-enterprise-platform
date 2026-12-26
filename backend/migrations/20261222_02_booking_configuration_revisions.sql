BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '30s';

-- Require the foundation before creating any revision objects.
SELECT configuration_version FROM public.booking_settings WHERE false;
CREATE TABLE public.booking_configuration_revisions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  change_id uuid NOT NULL,
  revision_number bigint NOT NULL UNIQUE CHECK (revision_number > 0),
  event_type text NOT NULL CHECK (event_type IN ('BASELINE','PUBLISH','REPLACE','CANCEL')),
  previous_revision_id uuid UNIQUE,
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp() CHECK (isfinite(recorded_at)),
  activates_at timestamptz NOT NULL CHECK (isfinite(activates_at)),
  effective_date date GENERATED ALWAYS AS ((activates_at AT TIME ZONE 'Asia/Colombo')::date) STORED,
  changes jsonb NOT NULL CHECK (jsonb_typeof(changes) = 'object'),
  schema_version smallint NOT NULL DEFAULT 1 CHECK (schema_version = 1),
  created_by uuid REFERENCES public.users(id) ON DELETE RESTRICT,
  actor_display_name text,
  reason text,
  UNIQUE (change_id, id),
  FOREIGN KEY (change_id, previous_revision_id)
    REFERENCES public.booking_configuration_revisions(change_id, id),
  CHECK (previous_revision_id IS DISTINCT FROM id),
  CHECK ((event_type IN ('REPLACE','CANCEL')) = (previous_revision_id IS NOT NULL)),
  CHECK ((event_type = 'BASELINE') = (revision_number = 1)),
  CHECK ((event_type = 'CANCEL') = (changes = '{}'::jsonb)),
  CHECK ((event_type = 'BASELINE' AND created_by IS NULL AND actor_display_name IS NULL)
      OR (event_type <> 'BASELINE' AND created_by IS NOT NULL
          AND actor_display_name IS NOT NULL AND btrim(actor_display_name) <> '')),
  CHECK (activates_at = recorded_at OR
    (activates_at > recorded_at AND (activates_at AT TIME ZONE 'Asia/Colombo')::time = time '00:00'))
);
CREATE UNIQUE INDEX booking_configuration_change_root ON public.booking_configuration_revisions(change_id)
  WHERE previous_revision_id IS NULL;
REVOKE ALL ON public.booking_configuration_revisions FROM PUBLIC;

CREATE FUNCTION public.reject_booking_revision_write() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Booking revision operation % is disabled', TG_OP USING ERRCODE = '42501';
END $$;
CREATE TRIGGER immutable_booking_revisions BEFORE UPDATE OR DELETE OR TRUNCATE
ON public.booking_configuration_revisions FOR EACH STATEMENT
EXECUTE FUNCTION public.reject_booking_revision_write();
-- Separate barrier so eventual insert authorization cannot remove the history guard.
CREATE TRIGGER booking_publication_disabled BEFORE INSERT ON public.booking_configuration_revisions
FOR EACH STATEMENT EXECUTE FUNCTION public.reject_booking_revision_write();
COMMIT;
