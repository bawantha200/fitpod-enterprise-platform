BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '30s';

LOCK TABLE public.booking_settings, public.booking_configuration_revisions,
  public.pod_booking_configurations IN ACCESS EXCLUSIVE MODE;

DO $preflight$
BEGIN
  IF public.booking_version_required() IS DISTINCT FROM true
     OR NOT EXISTS (SELECT FROM public.booking_configuration_revisions WHERE event_type='BASELINE')
     OR NOT has_column_privilege('fitpod_booking_publisher','public.booking_configuration_revisions','event_type','INSERT')
     OR EXISTS (SELECT FROM public.pods p WHERE p.deleted_at IS NULL AND NOT EXISTS
       (SELECT FROM public.pod_booking_configurations c WHERE c.pod_id=p.id))
  THEN RAISE EXCEPTION 'Versioned booking, the restricted publisher and all pod baselines are required';
  END IF;
  IF EXISTS (
    SELECT FROM (
      SELECT DISTINCT ON (change_id) event_type, activates_at, changes
      FROM public.booking_configuration_revisions ORDER BY change_id, revision_number DESC
    ) h WHERE h.event_type <> 'CANCEL' AND h.activates_at > clock_timestamp()
      AND h.changes ?| ARRAY['hours','cleaning','exceptions','changeoverDurationMinutes']
  ) THEN RAISE EXCEPTION 'Review pending global operational changes before separating publication scopes';
  END IF;
  IF EXISTS (SELECT FROM public.pod_booking_configurations c JOIN public.pods p ON p.id=c.pod_id
    WHERE p.deleted_at IS NULL AND (
      jsonb_typeof(c.configuration->'hours') IS DISTINCT FROM 'object'
      OR jsonb_typeof(c.configuration->'cleaning') IS DISTINCT FROM 'object'
      OR jsonb_typeof(c.configuration->'exceptions') IS DISTINCT FROM 'object'
      OR NOT EXISTS (SELECT FROM generate_series(5,60,5) AS valid(buffer)
                     WHERE to_jsonb(valid.buffer)=c.configuration->'changeoverDurationMinutes')
    )
  ) THEN RAISE EXCEPTION 'Review invalid or unqualified pod operational baselines before migration';
  END IF;
END
$preflight$;

ALTER TABLE public.booking_configuration_revisions
  ADD COLUMN pod_id uuid REFERENCES public.pods(id) ON DELETE RESTRICT,
  ADD CONSTRAINT booking_revision_pod_fields CHECK (pod_id IS NULL OR (
    event_type <> 'BASELINE' AND changes - ARRAY['hours','cleaning','exceptions','changeoverDurationMinutes'] = '{}'::jsonb
  ));

-- Published pod revisions always replay from the existing operational rows.
-- Keep the insert path for newly initialized pods and close the direct writer.
CREATE TRIGGER immutable_pod_booking_baselines BEFORE UPDATE OR DELETE OR TRUNCATE
ON public.pod_booking_configurations FOR EACH STATEMENT
EXECUTE FUNCTION public.reject_booking_revision_write();
REVOKE UPDATE (configuration, configuration_version, updated_at)
  ON public.pod_booking_configurations FROM fitpod_shared_runtime;
GRANT SELECT (pod_id) ON public.booking_configuration_revisions
  TO fitpod_shared_runtime, fitpod_booking_v4, fitpod_booking_publisher;
GRANT INSERT (pod_id) ON public.booking_configuration_revisions TO fitpod_booking_publisher;

-- Keep the installed restricted writer's identity, grants, target gate and
-- immutable snapshot checks. Refuse an unfamiliar writer definition.
DO $writer$
DECLARE
  definition text;
  original text := 'WHERE event_type<>''CANCEL'' AND CASE WHEN k IN (''changeoverDurationMinutes'',''availabilityIntervalMinutes'')';
  insertion text := ' SELECT jsonb_object_agg(k,val ORDER BY activates_at,revision_number) INTO terms FROM applicable;';
BEGIN
  definition := pg_get_functiondef(
    'public.issue_booking(uuid,uuid,text,timestamptz,timestamptz,numeric,bigint,integer,integer,integer)'::regprocedure
  );
  IF strpos(definition,original)=0 OR strpos(definition,insertion)=0 THEN
    RAISE EXCEPTION 'Unrecognized booking writer definition';
  END IF;
  definition := replace(definition,original,
    'WHERE h.pod_id IS NULL AND k <> ''changeoverDurationMinutes'' AND event_type<>''CANCEL'' AND CASE WHEN k IN (''availabilityIntervalMinutes'',''durations'')');
  definition := replace(definition,insertion,insertion || $terms$
 SELECT terms || jsonb_build_object('changeoverDurationMinutes', COALESCE(
   (SELECT h.changes->'changeoverDurationMinutes'
    FROM (SELECT DISTINCT ON (change_id) * FROM public.booking_configuration_revisions
          WHERE pod_id=pod ORDER BY change_id,revision_number DESC) h
    WHERE h.event_type<>'CANCEL' AND h.changes ? 'changeoverDurationMinutes'
      AND h.effective_date <= (starts AT TIME ZONE 'Asia/Colombo')::date
    ORDER BY h.activates_at DESC,h.revision_number DESC LIMIT 1),
   c.configuration->'changeoverDurationMinutes'))
 INTO STRICT terms FROM public.pod_booking_configurations c WHERE c.pod_id=pod;
$terms$);
  EXECUTE definition;
END
$writer$;

DO $verify$
BEGIN
  IF NOT has_column_privilege('fitpod_booking_publisher','public.booking_configuration_revisions','pod_id','INSERT')
    OR has_column_privilege('fitpod_shared_runtime','public.booking_configuration_revisions','pod_id','INSERT')
    OR has_column_privilege('fitpod_shared_runtime','public.pod_booking_configurations','configuration','UPDATE')
  THEN RAISE EXCEPTION 'Unexpected scoped publication privileges';
  END IF;
END
$verify$;

COMMIT;
