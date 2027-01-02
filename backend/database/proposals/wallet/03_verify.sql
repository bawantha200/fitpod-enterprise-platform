-- Proposal only. Disposable harness only. Never run on Neon.
BEGIN READ ONLY;
SET LOCAL search_path = pg_catalog, pg_temp;
SET LOCAL lock_timeout = '2s';
SET LOCAL statement_timeout = '15s';
DO $guard$
BEGIN
  IF current_database() <> 'postgres' OR session_user <> 'fitpod_fixture'
     OR current_user <> session_user OR inet_server_addr() IS DISTINCT FROM '127.0.0.1'::inet
     OR current_setting('neon.branch_id', true) IS NOT NULL THEN
    RAISE EXCEPTION 'Disposable Wallet fixture required';
  END IF;
END $guard$;
-- Immediate expansion check only. No transitions should have occurred.
DO $verify$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_attribute a JOIN pg_attrdef d ON d.adrelid=a.attrelid AND d.adnum=a.attnum
        WHERE a.attrelid='public.wallets'::regclass AND a.attname='status'
        AND format_type(a.atttypid,a.atttypmod)='character varying(20)' AND a.attnotnull
        AND pg_get_expr(d.adbin,d.adrelid)='''ACTIVE''::character varying')
    OR NOT EXISTS (SELECT FROM pg_constraint WHERE conrelid='public.wallets'::regclass
        AND conname='wallets_status_check' AND contype='c' AND convalidated)
    OR EXISTS (SELECT FROM public.wallets WHERE status IS DISTINCT FROM 'ACTIVE')
    OR EXISTS (SELECT FROM pg_roles WHERE rolname LIKE 'fitpod\_%' ESCAPE '\'
        AND rolname <> 'fitpod_fixture' AND has_column_privilege(oid,'public.wallets','status','INSERT,UPDATE'))
  THEN RAISE EXCEPTION 'Wallet expansion verification failed'; END IF;
END $verify$;
SELECT pg_get_constraintdef(oid) AS review_exact_allowed_values
  FROM pg_constraint WHERE conrelid='public.wallets'::regclass AND conname='wallets_status_check';
SELECT rolname,has_column_privilege(oid,'public.wallets','status','SELECT') AS readable
  FROM pg_roles WHERE rolname IN ('fitpod_shared_runtime','fitpod_booking_v4','fitpod_cafe_ledger','fitpod_cafe_runtime');
ROLLBACK;
