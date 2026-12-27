-- Reviewed shared development branch only. Requires an approved owner transaction
-- and SET LOCAL fitpod.retirement_repair_action = 'apply' or 'rollback'.
SET LOCAL search_path = pg_catalog;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '30s';

DO $repair$
DECLARE
  action constant text := current_setting('fitpod.retirement_repair_action', true);
  cafe_definition_hash constant text := 'a24a1bc1383d956f4f105fe59b0dd2a4f7f139ed3f1745be23c806115c7009ba';
  cafe_projection constant text := 'to_jsonb(x) - ''cafe_cancelled_at''';
  historical_projection constant text := $projection$jsonb_build_object(
            'id', x.id,
            'booking_id', x.booking_id,
            'cafe_order_id', x.cafe_order_id,
            'customer_id', x.customer_id,
            'payment_type', x.payment_type,
            'amount', x.amount,
            'payment_gateway', x.payment_gateway,
            'gateway_transaction_id', x.gateway_transaction_id,
            'merchant_order_id', x.merchant_order_id,
            'status', x.status,
            'paid_at', x.paid_at,
            'created_at', x.created_at
          )$projection$;
  cafe_guard constant text := 'OR p.cafe_order_id IS NOT NULL';
  payment_guard constant text := cafe_guard || '
                  OR p.topup_request_key IS NOT NULL
                  OR p.topup_cancelled_at IS NOT NULL';
  target oid := to_regprocedure('public.m026_retired_ids()');
  saved_owner oid;
  saved_acl aclitem[];
  installed text;
  body text;
  original text;
  corrected text;
  expected text;
  candidate text;
  baseline_ids uuid[];
  candidate_ids uuid[];
  recognized integer;
BEGIN
  IF action IS NULL OR action NOT IN ('apply', 'rollback') THEN
    RAISE EXCEPTION 'Set the retirement repair action in an explicit owner transaction';
  END IF;
  IF current_database() <> 'fitpod_db'
    OR current_setting('neon.branch_id', true) IS DISTINCT FROM 'br-green-sunset-ao1gag58'
    OR session_user <> 'neondb_owner' OR current_user <> session_user
    OR target IS NULL OR current_setting('transaction_read_only') <> 'off' THEN
    RAISE EXCEPTION 'Unexpected retirement repair target';
  END IF;

  -- The issuer and publisher coordinate on booking_settings. Hold the lock
  -- until the operator commits or rolls back.
  LOCK TABLE public.booking_settings IN EXCLUSIVE MODE;
  SELECT p.proowner, p.proacl, p.prosrc, pg_get_functiondef(p.oid)
    INTO STRICT saved_owner, saved_acl, body, installed
    FROM pg_proc p WHERE p.oid = target;
  IF saved_owner <> session_user::regrole::oid
    OR saved_owner <> (SELECT relowner FROM pg_class WHERE oid = 'public.bookings'::regclass)
    OR (SELECT count(*) FROM aclexplode(saved_acl)) <> 4
    OR EXISTS (SELECT FROM aclexplode(saved_acl) a WHERE a.grantor <> saved_owner
      OR a.is_grantable OR a.privilege_type <> 'EXECUTE' OR a.grantee NOT IN
        (saved_owner, 'fitpod_booking_v4'::regrole, 'fitpod_shared_runtime'::regrole, 'fitpod_booking_publisher'::regrole)) THEN
    RAISE EXCEPTION 'Unexpected retirement owner or grants';
  END IF;

  -- Derive both exact forms from the known Cafe definition. The approved
  -- fingerprints, function identity and policy outside these clauses stay intact.
  original := replace(replace(installed, historical_projection, cafe_projection), payment_guard, cafe_guard);
  IF encode(sha256(convert_to(original, 'UTF8')), 'hex') <> cafe_definition_hash THEN
    RAISE EXCEPTION 'Unreviewed retirement definition';
  END IF;
  corrected := replace(replace(original, cafe_projection, historical_projection), cafe_guard, payment_guard);
  IF corrected = original OR (installed <> original AND installed <> corrected) THEN
    RAISE EXCEPTION 'Unexpected retirement repair form';
  END IF;

  IF action = 'apply' THEN
    expected := corrected;
    IF installed = original THEN
      -- Recheck the owner's read-only result against the locked state. Compare
      -- the sets of IDs inside the database and emit only a count.
      PERFORM set_config('TimeZone', 'UTC', true);
      PERFORM set_config('DateStyle', 'ISO, YMD', true);
      candidate := replace(replace(body, cafe_projection,
        cafe_projection || ' - ''topup_request_key'' - ''topup_cancelled_at'''), cafe_guard, payment_guard);
      EXECUTE 'SELECT array_agg(id ORDER BY id) FROM (' || candidate || ') AS matched' INTO baseline_ids;
      candidate := replace(replace(body, cafe_projection, historical_projection), cafe_guard, payment_guard);
      EXECUTE 'SELECT array_agg(id ORDER BY id) FROM (' || candidate || ') AS matched' INTO candidate_ids;
      IF cardinality(baseline_ids) IS DISTINCT FROM 18 OR baseline_ids IS DISTINCT FROM candidate_ids THEN
        RAISE EXCEPTION 'Fixed payment projection failed historical cohort verification';
      END IF;
    END IF;
  ELSE
    expected := original;
  END IF;

  IF installed <> expected THEN
    EXECUTE expected;
  END IF;
  IF NOT EXISTS (SELECT FROM pg_proc p WHERE p.oid = target AND p.proowner = saved_owner
    AND p.proacl = saved_acl AND pg_get_functiondef(p.oid) = expected) THEN
    RAISE EXCEPTION 'Retirement definition, owner or grants changed unexpectedly';
  END IF;
  SELECT count(*) INTO recognized FROM public.m026_retired_ids();
  IF action = 'apply' AND (recognized <> 18 OR (baseline_ids IS NOT NULL AND NOT EXISTS (
    SELECT FROM (SELECT array_agg(id ORDER BY id) AS ids FROM public.m026_retired_ids() AS r(id)) actual
    WHERE actual.ids = baseline_ids))) THEN
    RAISE EXCEPTION 'Installed retirement function failed cohort verification';
  END IF;
  RAISE NOTICE 'Retirement repair %, definition changed %, recognized %', action, installed <> expected, recognized;
END
$repair$;
