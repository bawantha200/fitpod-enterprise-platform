-- Executed inside the guarded operator transaction.  Do not add BEGIN/COMMIT
-- here: the runner verifies the complete result before it commits.

-- A complete effective configuration is stored per pod. This is intentionally
-- separate from booking_configuration_revisions: those revisions remain the
-- historical global/template audit stream, while this table is the effective
-- operational policy for one pod.
CREATE TABLE IF NOT EXISTS public.pod_booking_configurations (
  pod_id uuid PRIMARY KEY REFERENCES public.pods(id) ON DELETE RESTRICT,
  configuration jsonb NOT NULL,
  configuration_version bigint NOT NULL DEFAULT 1 CHECK (configuration_version > 0),
  source_revision bigint,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CHECK (jsonb_typeof(configuration) = 'object')
);

CREATE INDEX IF NOT EXISTS pod_booking_configurations_updated_idx
  ON public.pod_booking_configurations(updated_at);

-- Pricing remains canonical in booking_pricing_rules so issued breakdowns keep
-- their existing foreign keys. NULL means the reviewed global/template rule;
-- a UUID scopes a rule to exactly one pod.
ALTER TABLE public.booking_pricing_rules
  ADD COLUMN IF NOT EXISTS pod_id uuid REFERENCES public.pods(id) ON DELETE RESTRICT;

CREATE INDEX IF NOT EXISTS booking_pricing_rules_pod_active_idx
  ON public.booking_pricing_rules(pod_id, is_active, applicable_days);

-- The legacy index was global-only and therefore rejects the second pod's
-- copied default. Install the replacement safeguards before removing it.
CREATE UNIQUE INDEX IF NOT EXISTS booking_pricing_rules_one_active_default_global_idx
  ON public.booking_pricing_rules(is_default)
  WHERE is_default IS TRUE AND is_active IS TRUE AND pod_id IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS booking_pricing_rules_one_active_default_pod_idx
  ON public.booking_pricing_rules(pod_id)
  WHERE is_default IS TRUE AND is_active IS TRUE AND pod_id IS NOT NULL;

-- A same-named index from an earlier partial attempt is not trusted merely
-- because it exists. Verify the known legacy definition before dropping it.
DO $legacy_index$
DECLARE
  definition text;
BEGIN
  SELECT pg_get_indexdef(i.indexrelid) INTO definition
  FROM pg_index i
  JOIN pg_class c ON c.oid = i.indexrelid
  WHERE c.relname = 'unique_active_default_pricing_rule'
    AND i.indrelid = 'public.booking_pricing_rules'::regclass;
  IF definition IS NOT NULL AND definition <> 'CREATE UNIQUE INDEX unique_active_default_pricing_rule ON public.booking_pricing_rules USING btree (is_default) WHERE ((is_default = true) AND (is_active = true))' THEN
    RAISE EXCEPTION 'Unexpected legacy pricing index definition: %', definition
      USING ERRCODE = 'check_violation';
  END IF;
  IF definition IS NOT NULL THEN
    DROP INDEX public.unique_active_default_pricing_rule;
  END IF;
END
$legacy_index$;

-- If a previous attempt left any pod-scoped index under the old name, remove
-- it after the reviewed replacement exists so there is one scoped invariant.
DROP INDEX IF EXISTS public.booking_pricing_rules_one_active_default_per_pod_idx;

DO $pricing_state$
DECLARE
  global_count integer;
  pod_count integer;
BEGIN
  SELECT count(*) INTO global_count
  FROM public.booking_pricing_rules WHERE pod_id IS NULL;
  IF global_count = 0 THEN
    RAISE EXCEPTION 'No global pricing template exists' USING ERRCODE = 'check_violation';
  END IF;
  SELECT count(*) INTO pod_count FROM public.pods WHERE deleted_at IS NULL;
  IF EXISTS (
    SELECT 1 FROM public.pods p
    WHERE p.deleted_at IS NULL
      AND (SELECT count(*) FROM public.booking_pricing_rules r WHERE r.pod_id = p.id) > 0
      AND (SELECT count(*) FROM public.booking_pricing_rules r WHERE r.pod_id = p.id) <> global_count
  ) THEN
    RAISE EXCEPTION 'Partial or inconsistent pod pricing state detected' USING ERRCODE = 'check_violation';
  END IF;
  -- Keep the variable in the guard so an empty pod set is explicit and easy
  -- to diagnose in migration logs.
  PERFORM pod_count;
END
$pricing_state$;

-- Copy the currently effective global rules once. Each pod then owns its
-- future pricing edits; existing booking breakdown foreign keys still point
-- at the original global rule rows.
INSERT INTO public.booking_pricing_rules
  (id, rule_name, start_time, end_time, price_per_hour, is_default, is_active,
   applicable_days, created_at, updated_at, pod_id)
SELECT gen_random_uuid(), r.rule_name, r.start_time, r.end_time, r.price_per_hour,
       r.is_default, r.is_active, r.applicable_days, r.created_at, r.updated_at, p.id
FROM public.booking_pricing_rules r
CROSS JOIN public.pods p
WHERE r.pod_id IS NULL AND p.deleted_at IS NULL
  AND NOT EXISTS (SELECT 1 FROM public.booking_pricing_rules x WHERE x.pod_id = p.id);

CREATE OR REPLACE FUNCTION public.fitpod_build_pod_booking_configuration()
RETURNS jsonb
LANGUAGE sql
STABLE
SET search_path = pg_catalog, public
AS $function$
  SELECT jsonb_build_object(
    'timezone', s.timezone,
    'availabilityIntervalMinutes', s.availability_interval_minutes,
    'soloHoldMinutes', s.hold_duration_minutes,
    'groupSharedDeadlineMinutes', COALESCE(s.group_booking_expiry_minutes, s.hold_duration_minutes),
    'paidCancellationWindowMinutes', COALESCE(s.paid_cancellation_window_minutes, 60),
    'maxAdvanceBookingDays', s.max_advance_booking_days,
    'changeoverDurationMinutes', s.changeover_duration_minutes,
    'durations', COALESCE((SELECT jsonb_object_agg(d.id::text, jsonb_build_object(
      'minutes', d.duration_minutes, 'active', d.is_active, 'order', d.sort_order))
      FROM public.booking_durations d), '{}'::jsonb),
    'hours', COALESCE((SELECT jsonb_object_agg(h.weekday::text, h.ranges)
      FROM (SELECT weekday, jsonb_agg(jsonb_build_array(to_char(open_time,'HH24:MI'),to_char(close_time,'HH24:MI'))
        ORDER BY open_time) AS ranges FROM public.operating_hours
        WHERE is_active GROUP BY weekday) h), '{}'::jsonb),
    'cleaning', COALESCE((SELECT jsonb_object_agg(c.id::text, jsonb_build_object(
      'weekday', c.weekday, 'period', jsonb_build_array(to_char(c.start_time,'HH24:MI'),to_char(c.end_time,'HH24:MI')),
      'active', c.is_active)) FROM public.cleaning_windows c), '{}'::jsonb),
    'exceptions', COALESCE((SELECT jsonb_object_agg(e.exception_date::text, jsonb_build_object(
      'period', CASE WHEN e.is_closed THEN NULL ELSE jsonb_build_array(to_char(e.open_time,'HH24:MI'),to_char(e.close_time,'HH24:MI')) END,
      'reason', COALESCE(e.reason,''))) FROM public.booking_schedule_exceptions e), '{}'::jsonb)
  ) FROM public.booking_settings s WHERE s.id = 1;
$function$;

DO $configuration_state$
DECLARE
  active_pods integer;
  configured_pods integer;
BEGIN
  SELECT count(*) INTO active_pods FROM public.pods WHERE deleted_at IS NULL;
  SELECT count(*) INTO configured_pods
    FROM public.pod_booking_configurations c
    JOIN public.pods p ON p.id = c.pod_id WHERE p.deleted_at IS NULL;
  IF configured_pods > 0 AND configured_pods <> active_pods THEN
    RAISE EXCEPTION 'Partial or inconsistent pod configuration state detected'
      USING ERRCODE = 'check_violation';
  END IF;
END
$configuration_state$;

-- Existing pods retain the current global policy at migration time. Future
-- edits are isolated because the resolver reads this row first.
INSERT INTO public.pod_booking_configurations (pod_id, configuration, source_revision)
SELECT p.id, public.fitpod_build_pod_booking_configuration(),
       NULLIF((SELECT configuration_version FROM public.booking_settings WHERE id=1), 0)
FROM public.pods p
WHERE p.deleted_at IS NULL
  AND public.fitpod_build_pod_booking_configuration() IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM public.pod_booking_configurations c WHERE c.pod_id = p.id);

CREATE OR REPLACE FUNCTION public.fitpod_initialize_pod_booking_configuration()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
BEGIN
  INSERT INTO public.pod_booking_configurations (pod_id, configuration, source_revision)
  SELECT NEW.id,
         public.fitpod_build_pod_booking_configuration(),
         (SELECT configuration_version FROM public.booking_settings WHERE id=1);
  INSERT INTO public.booking_pricing_rules
    (id, rule_name, start_time, end_time, price_per_hour, is_default, is_active,
     applicable_days, created_at, updated_at, pod_id)
  SELECT gen_random_uuid(), r.rule_name, r.start_time, r.end_time, r.price_per_hour,
         r.is_default, r.is_active, r.applicable_days, r.created_at, r.updated_at, NEW.id
  FROM public.booking_pricing_rules r
  WHERE r.pod_id IS NULL;
  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS fitpod_initialize_pod_booking_configuration ON public.pods;
CREATE TRIGGER fitpod_initialize_pod_booking_configuration
AFTER INSERT ON public.pods
FOR EACH ROW EXECUTE FUNCTION public.fitpod_initialize_pod_booking_configuration();

DO $roles$
BEGIN
  IF NOT (EXISTS (SELECT FROM pg_roles WHERE rolname = 'fitpod_shared_runtime')
      AND EXISTS (SELECT FROM pg_roles WHERE rolname = 'fitpod_booking_v4')
      AND EXISTS (SELECT FROM pg_roles WHERE rolname = 'fitpod_booking_publisher')) THEN
    RAISE EXCEPTION 'Required restricted FitPod runtime roles are missing';
  END IF;
END
$roles$;

GRANT SELECT ON public.pod_booking_configurations
  TO fitpod_shared_runtime, fitpod_booking_v4, fitpod_booking_publisher;
GRANT UPDATE (configuration, configuration_version, updated_at)
  ON public.pod_booking_configurations TO fitpod_shared_runtime;

-- Runtime readers need the newly added discriminator. No runtime role is
-- granted ownership, pricing-rule writes, pod_id updates, or configuration
-- table INSERT/DELETE privileges.
GRANT SELECT (pod_id) ON public.booking_pricing_rules
  TO fitpod_shared_runtime, fitpod_booking_v4, fitpod_booking_publisher;
