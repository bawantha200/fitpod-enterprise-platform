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

-- No logins or memberships. Only the disposable harness may SET ROLE.
CREATE ROLE wallet_lab_owner NOLOGIN;
CREATE ROLE wallet_lab_operator NOLOGIN;
CREATE ROLE wallet_lab_reviewer NOLOGIN;
CREATE SCHEMA wallet_lab AUTHORIZATION wallet_lab_owner;
REVOKE ALL ON SCHEMA wallet_lab FROM PUBLIC;
GRANT USAGE ON SCHEMA wallet_lab TO fitpod_shared_runtime,fitpod_booking_v4,
  fitpod_cafe_runtime,fitpod_cafe_ledger,wallet_lab_operator,wallet_lab_reviewer;
GRANT SELECT(id,status),UPDATE(status) ON public.wallets TO wallet_lab_owner;
GRANT SELECT(id,user_id) ON public.staff_profiles TO wallet_lab_owner;
GRANT INSERT(id,staff_id,action,target_entity,details,created_at),
  SELECT(id,target_entity,details,created_at) ON public.audit_logs TO wallet_lab_owner;

-- A last line of defence for balance changes, including the existing Café definer.
CREATE FUNCTION wallet_lab.guard_debit() RETURNS trigger LANGUAGE plpgsql
SET search_path=pg_catalog,pg_temp AS $$
BEGIN
  IF NEW.balance < OLD.balance AND OLD.status IS DISTINCT FROM 'ACTIVE' THEN
    RAISE EXCEPTION 'Wallet inactive' USING ERRCODE='FW001';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION wallet_lab.guard_debit() FROM PUBLIC;
CREATE TRIGGER wallet_lab_debit BEFORE UPDATE OF balance ON public.wallets
FOR EACH ROW EXECUTE FUNCTION wallet_lab.guard_debit();

CREATE FUNCTION wallet_lab.ready() RETURNS boolean LANGUAGE sql STABLE
SET search_path=pg_catalog,pg_temp AS $$
  SELECT current_database()='postgres' AND session_user='fitpod_fixture'
    AND inet_server_addr()='127.0.0.1'::inet AND current_setting('neon.branch_id',true) IS NULL
    AND EXISTS (SELECT FROM pg_attribute WHERE attrelid='public.wallets'::regclass
      AND attname='status' AND attnotnull AND NOT attisdropped)
    AND EXISTS (SELECT FROM pg_constraint WHERE conrelid='public.wallets'::regclass
      AND conname='wallets_status_check' AND convalidated)
    AND EXISTS (SELECT FROM pg_trigger WHERE tgrelid='public.wallets'::regclass
      AND tgname='wallet_lab_debit' AND tgenabled IN ('O','A')
      AND tgfoid='wallet_lab.guard_debit()'::regprocedure)
$$;
REVOKE ALL ON FUNCTION wallet_lab.ready() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION wallet_lab.ready() TO fitpod_shared_runtime,fitpod_booking_v4,
  fitpod_cafe_runtime,fitpod_cafe_ledger,wallet_lab_owner;
DO $$ BEGIN
  IF wallet_lab.ready() IS NOT TRUE THEN RAISE EXCEPTION 'Missing Wallet expansion'; END IF;
END $$;

-- Only the protected service adapter receives execution rights. A caller cannot supply a balance.
CREATE FUNCTION wallet_lab.transition(target uuid, actor uuid, desired text, reason text,
  correlation uuid, expected_count bigint) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,pg_temp AS $$
DECLARE prior text; event jsonb; previous jsonb; revisions bigint; profile uuid;
BEGIN
  IF wallet_lab.ready() IS NOT TRUE OR desired IS NULL OR desired NOT IN ('ACTIVE','INACTIVE')
     OR reason IS NULL OR reason NOT IN ('REVIEW','CUSTOMER_REQUEST')
     OR correlation IS NULL
  THEN RAISE EXCEPTION 'Invalid transition'; END IF;
  SELECT id INTO STRICT profile FROM public.staff_profiles WHERE user_id=actor;
  SELECT status INTO STRICT prior FROM public.wallets WHERE id=target FOR UPDATE;
  event := jsonb_build_object('wallet',target,'actor',actor,'to',desired,'reason',reason);
  SELECT details::jsonb INTO previous FROM public.audit_logs WHERE id=correlation AND target_entity='wallet.status';
  IF FOUND THEN
    IF previous @> event THEN RETURN false; END IF;
    RAISE EXCEPTION 'Correlation conflict';
  END IF;
  SELECT count(*) INTO revisions FROM public.audit_logs WHERE target_entity='wallet.status'
    AND (CASE WHEN target_entity='wallet.status' THEN details::jsonb END)->>'wallet'=target::text;
  IF revisions IS DISTINCT FROM expected_count THEN RAISE EXCEPTION 'Stale transition'; END IF;
  IF prior=desired THEN RETURN false; END IF;
  UPDATE public.wallets SET status=desired WHERE id=target;
  INSERT INTO public.audit_logs(id,staff_id,action,target_entity,details,created_at)
    VALUES(correlation,profile,'UPDATE','wallet.status',
      (event || jsonb_build_object('from',prior,'version',revisions+1))::text,clock_timestamp());
  RETURN true;
END $$;
ALTER FUNCTION wallet_lab.transition(uuid,uuid,text,text,uuid,bigint) OWNER TO wallet_lab_owner;
REVOKE ALL ON FUNCTION wallet_lab.transition(uuid,uuid,text,text,uuid,bigint) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION wallet_lab.transition(uuid,uuid,text,text,uuid,bigint) TO wallet_lab_operator;

-- Separate append-only receipt, not a second payment. payment_id from the callback is unsigned.
CREATE TABLE wallet_lab.capture (
  payment uuid NOT NULL REFERENCES public.payments(id),
  reported_reference varchar(255) NOT NULL,
  amount_text varchar(32) NOT NULL, currency varchar(8) NOT NULL,
  received_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY(payment,reported_reference,amount_text,currency)
);
REVOKE ALL ON wallet_lab.capture FROM PUBLIC;
GRANT SELECT,INSERT(payment,reported_reference,amount_text,currency) ON wallet_lab.capture TO fitpod_booking_v4;
CREATE VIEW wallet_lab.review AS
  SELECT c.*,p.merchant_order_id,p.status,p.amount AS expected_amount
  FROM wallet_lab.capture c JOIN public.payments p ON p.id=c.payment
  WHERE p.status<>'SUCCESS' OR p.gateway_transaction_id IS DISTINCT FROM c.reported_reference
    OR c.currency<>'LKR' OR c.amount_text<>p.amount::text
    OR (SELECT count(*) FROM public.wallet_transactions t JOIN public.wallets w ON w.id=t.wallet_id
        WHERE t.payment_id=p.id AND t.transaction_type='TOPUP' AND t.amount=p.amount
          AND w.customer_id=p.customer_id)<>1;
REVOKE ALL ON wallet_lab.review FROM PUBLIC;
GRANT SELECT ON wallet_lab.review TO wallet_lab_reviewer;
COMMIT;
