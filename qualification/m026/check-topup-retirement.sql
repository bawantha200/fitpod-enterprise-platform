-- Owner-only, read-only comparison. Use the approved direct development branch.
-- Report counts only. The installed function, data and grants remain untouched.
BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;
SET LOCAL statement_timeout = '15s';
SET LOCAL search_path = pg_catalog;
SET LOCAL timezone = 'UTC';
SET LOCAL datestyle = 'ISO, YMD';

DO $check$
DECLARE
  installed text;
  candidate text;
  projection constant text := 'to_jsonb(x) - ''cafe_cancelled_at''';
  payment_guard constant text := 'OR p.cafe_order_id IS NOT NULL';
  current_count integer;
  projected_count integer;
  eligible_count integer;
BEGIN
  IF current_database() <> 'fitpod_db'
    OR current_setting('neon.branch_id', true) IS DISTINCT FROM 'br-green-sunset-ao1gag58'
    OR session_user <> 'neondb_owner' OR current_user <> session_user THEN
    RAISE EXCEPTION 'Unexpected retirement check target';
  END IF;

  SELECT p.prosrc INTO STRICT installed FROM pg_proc p
  WHERE p.oid = 'public.m026_retired_ids()'::regprocedure
    AND p.proowner = session_user::regrole::oid
    AND encode(sha256(convert_to(regexp_replace(pg_get_functiondef(p.oid),
      '[[:space:]]+', ' ', 'g'), 'UTF8')), 'hex')
        = '96899d2b37aa0f4f791c7119ffba5b3053996e42c944c6a990e62a516ede48ea';

  SELECT count(*) INTO current_count FROM public.m026_retired_ids();
  candidate := replace(installed, projection,
    projection || ' - ''topup_request_key'' - ''topup_cancelled_at''');
  EXECUTE 'SELECT count(*) FROM (' || candidate || ') AS matches' INTO projected_count;
  candidate := replace(candidate, payment_guard,
    payment_guard || ' OR p.topup_request_key IS NOT NULL OR p.topup_cancelled_at IS NOT NULL');
  EXECUTE 'SELECT count(*) FROM (' || candidate || ') AS matches' INTO eligible_count;

  RAISE NOTICE 'Recognized today %, with original payment projection %, with non-null field guards %',
    current_count, projected_count, eligible_count;
  IF projected_count <> 18 OR eligible_count <> 18 THEN
    RAISE EXCEPTION 'Additional retirement evidence differs from the reviewed cohort';
  END IF;
END
$check$;

ROLLBACK;
