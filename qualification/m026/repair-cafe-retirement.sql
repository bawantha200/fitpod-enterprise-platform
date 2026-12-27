-- Owner-only qualification repair for the reviewed shared development branch.
-- Already committed there. Keep outside the regular migration runner.
-- Run only in a separately approved, isolated owner transaction.
-- These two digests pin the complete pg_get_functiondef output, including the
-- original 18 fingerprints, activation, branch restriction and function settings.
DO $repair$
DECLARE
  original CONSTANT text := '51b45e5eeba95ae7ae83038a2b6d1d679c1bab5fa3f0cf3caea1f4dd8f94bd1c';
  corrected CONSTANT text := '96899d2b37aa0f4f791c7119ffba5b3053996e42c944c6a990e62a516ede48ea';
  target oid := to_regprocedure('public.m026_retired_ids()');
  definition text;
  digest text;
  saved_acl aclitem[];
  saved_owner oid;
  recognized integer;
BEGIN
  IF current_database() <> 'fitpod_db'
    OR current_setting('neon.branch_id', true) IS DISTINCT FROM 'br-green-sunset-ao1gag58'
    OR session_user <> 'neondb_owner' OR current_user <> session_user
    OR target IS NULL THEN
    RAISE EXCEPTION 'Unexpected retirement repair target';
  END IF;

  SELECT proacl, proowner INTO STRICT saved_acl, saved_owner FROM pg_proc WHERE oid = target;
  IF saved_owner <> session_user::regrole::oid
    OR saved_owner <> (SELECT relowner FROM pg_class WHERE oid = 'public.bookings'::regclass)
    OR (SELECT count(*) FROM aclexplode(saved_acl)) <> 4
    OR EXISTS (SELECT FROM aclexplode(saved_acl) a WHERE a.grantor <> saved_owner
      OR a.is_grantable OR a.privilege_type <> 'EXECUTE' OR a.grantee NOT IN
        (saved_owner, 'fitpod_booking_v4'::regrole, 'fitpod_shared_runtime'::regrole, 'fitpod_booking_publisher'::regrole)) THEN
    RAISE EXCEPTION 'Unexpected retirement owner or grants';
  END IF;

  definition := pg_get_functiondef(target);
  digest := encode(sha256(convert_to(regexp_replace(definition, '[[:space:]]+', ' ', 'g'), 'UTF8')), 'hex');
  IF digest = corrected THEN
    RAISE NOTICE 'Cafe retirement compatibility already applied';
    RETURN;
  END IF;
  IF digest <> original THEN
    RAISE EXCEPTION 'Unreviewed retirement definition';
  END IF;

  -- Preserve the pinned list in place. Never derive replacement fingerprints.
  definition := replace(definition,
    'jsonb_agg(to_jsonb(x) ORDER BY to_jsonb(x)) FROM public.payments x',
    'jsonb_agg( to_jsonb(x) - ''cafe_cancelled_at'' ORDER BY (to_jsonb(x) - ''cafe_cancelled_at'') ) FROM public.payments x');
  definition := replace(definition,
    'AND NOT EXISTS (SELECT FROM public.payments p WHERE p.booking_id=b.id AND p.status NOT IN (''SUCCESS'',''FAILED''))',
    'AND NOT EXISTS ( SELECT FROM public.payments p WHERE p.booking_id=b.id AND p.status NOT IN (''SUCCESS'',''FAILED'') )
        AND NOT EXISTS ( SELECT FROM public.payments p WHERE p.booking_id=b.id
          AND ( p.cafe_cancelled_at IS NOT NULL OR p.cafe_order_id IS NOT NULL ) )');
  IF encode(sha256(convert_to(regexp_replace(definition, '[[:space:]]+', ' ', 'g'), 'UTF8')), 'hex') <> corrected THEN
    RAISE EXCEPTION 'Repair differs from the reviewed correction';
  END IF;
  EXECUTE definition;
  SELECT count(*) INTO recognized FROM public.m026_retired_ids();
  IF recognized <> 18 OR NOT EXISTS (SELECT FROM pg_proc WHERE oid = target AND proowner = saved_owner
    AND proacl = saved_acl AND pg_get_functiondef(oid) = definition) THEN
    RAISE EXCEPTION 'Retirement verification failed';
  END IF;
  RAISE NOTICE 'Cafe retirement compatibility applied and verified';
END
$repair$;
