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

DO $$ BEGIN
  IF wallet_lab.ready() IS NOT TRUE THEN RAISE EXCEPTION 'Missing isolated enforcement'; END IF;
END $$;

CREATE VIEW wallet_lab.transitions WITH (security_barrier=true) AS
  SELECT id AS correlation, created_at AS "occurredAt",
    details::jsonb->>'wallet' AS wallet, details::jsonb->>'actor' AS actor,
    details::jsonb->>'from' AS previous, details::jsonb->>'to' AS status,
    details::jsonb->>'reason' AS reason
  FROM public.audit_logs WHERE target_entity='wallet.status';
ALTER VIEW wallet_lab.transitions OWNER TO wallet_lab_owner;
REVOKE ALL ON wallet_lab.transitions FROM PUBLIC;
GRANT SELECT ON wallet_lab.transitions TO wallet_lab_operator;
GRANT SELECT(id,status) ON public.wallets TO wallet_lab_operator;
GRANT EXECUTE ON FUNCTION wallet_lab.ready() TO wallet_lab_operator;
COMMIT;
