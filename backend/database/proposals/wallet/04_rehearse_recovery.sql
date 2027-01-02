-- Proposal only. Disposable harness only. Never run on Neon.
BEGIN;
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
-- Dry run only, before lifecycle use. Keep the column in any real incident.
LOCK TABLE public.wallets IN ACCESS EXCLUSIVE MODE;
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
DO $unused$
BEGIN
  IF EXISTS (SELECT FROM public.audit_logs WHERE target_entity='wallet.status') THEN
    RAISE EXCEPTION 'Retain lifecycle evidence';
  END IF;
END $unused$;
ALTER TABLE public.wallets DROP COLUMN status RESTRICT;
DO $baseline$
BEGIN
  IF (SELECT array_agg(attname::text || ':' || format_type(atttypid,atttypmod) ORDER BY attnum)
      FROM pg_attribute WHERE attrelid='public.wallets'::regclass AND attnum>0 AND NOT attisdropped)
      IS DISTINCT FROM ARRAY['id:uuid','customer_id:uuid','balance:numeric(12,2)',
          'created_at:timestamp with time zone','updated_at:timestamp with time zone']
    OR EXISTS (SELECT FROM pg_attribute WHERE attrelid='public.wallets'::regclass
               AND attnum>0 AND NOT attisdropped AND NOT attnotnull)
    OR NOT EXISTS (SELECT FROM pg_class WHERE oid='public.wallets'::regclass AND relkind='r'
                   AND NOT relrowsecurity AND NOT relforcerowsecurity AND NOT relispartition)
    OR EXISTS (SELECT FROM pg_trigger WHERE tgrelid='public.wallets'::regclass AND NOT tgisinternal)
    OR EXISTS (SELECT FROM pg_inherits WHERE 'public.wallets'::regclass IN (inhparent,inhrelid))
    OR (SELECT count(*) FROM pg_constraint WHERE conrelid='public.wallets'::regclass AND convalidated
         AND pg_get_constraintdef(oid) IN ('PRIMARY KEY (id)','UNIQUE (customer_id)',
           'FOREIGN KEY (customer_id) REFERENCES public.customer_profiles(id)',
           'CHECK ((balance >= (0)::numeric))')) <> 4
    OR NOT EXISTS (SELECT FROM pg_constraint WHERE conrelid='public.wallet_transactions'::regclass
         AND convalidated AND pg_get_constraintdef(oid)='FOREIGN KEY (wallet_id) REFERENCES public.wallets(id)')
    OR EXISTS (SELECT FROM pg_roles WHERE rolname LIKE 'fitpod\_%' ESCAPE '\'
         AND rolname <> 'fitpod_fixture' AND has_table_privilege(oid,'public.wallets','INSERT,UPDATE,DELETE,TRUNCATE'))
  THEN RAISE EXCEPTION 'Unexpected Wallet baseline or excessive privileges'; END IF;
END $baseline$;
ROLLBACK;
