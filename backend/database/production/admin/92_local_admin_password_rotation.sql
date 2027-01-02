-- Add a device-authorized, bounded renewal operation for the local password writer.
-- Replace the PUBLIC enrollment digest placeholder with the device enrollment
-- digest produced by the private Windows setup command, never its secret seed.
BEGIN;
SET LOCAL lock_timeout='4s';
SET LOCAL statement_timeout='30s';
SELECT pg_advisory_xact_lock(46190,2);
DO $guard$
BEGIN
 IF current_database()<>'fitpod_db' OR current_setting('neon.branch_id',true) IS DISTINCT FROM 'br-green-sunset-ao1gag58'
  OR current_user<>'neondb_owner' OR session_user<>current_user THEN RAISE EXCEPTION 'Wrong rotation target'; END IF;
 IF NOT public.fitpod_admin_writer_isolated()
  OR NOT EXISTS(SELECT FROM pg_roles r WHERE r.rolname='fitpod_admin_password_runtime'
    AND r.rolcanlogin AND r.rolconnlimit=2 AND r.rolvaliduntil>clock_timestamp()
    AND r.rolvaliduntil<>'infinity'::timestamptz
    AND NOT(r.rolinherit OR r.rolsuper OR r.rolcreaterole OR r.rolcreatedb OR r.rolreplication OR r.rolbypassrls))
  OR to_regprocedure('public.fitpod_admin_local_password_authorize(uuid,uuid,text,text)') IS NULL
  OR to_regprocedure('public.fitpod_admin_local_password_change(uuid,uuid,uuid,text)') IS NULL
  OR to_regclass('public.fitpod_admin_password_rotation_state') IS NOT NULL
  OR to_regprocedure('public.fitpod_admin_local_password_rotation_status()') IS NOT NULL
  OR to_regprocedure('public.fitpod_admin_local_password_rotate(text,text)') IS NOT NULL
  OR EXISTS(SELECT FROM pg_stat_activity WHERE usename='fitpod_admin_password_runtime')
  OR EXISTS(SELECT FROM pg_prepared_xacts WHERE database=current_database())
 THEN RAISE EXCEPTION 'Unexpected rotation prerequisites'; END IF;
END $guard$;

CREATE TABLE public.fitpod_admin_password_rotation_state (
 singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton),
 anchor text NOT NULL CHECK(anchor ~ '^[a-f0-9]{64}$'),
 remaining integer NOT NULL CHECK(remaining BETWEEN 0 AND 64),
 last_rotated_at timestamptz
);
REVOKE ALL ON TABLE public.fitpod_admin_password_rotation_state FROM PUBLIC,fitpod_admin_password_runtime,
 fitpod_admin_setup_runtime,fitpod_shared_runtime,fitpod_staff_app;
-- The anchor is a one-way hash, not the seed or usable proof.
INSERT INTO public.fitpod_admin_password_rotation_state(singleton,anchor,remaining)
VALUES (true,'__FITPOD_ROTATION_ANCHOR__',64);

CREATE FUNCTION public.fitpod_admin_local_password_rotation_status()
RETURNS TABLE(anchor text,remaining integer,expires_at timestamptz,due boolean)
LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $fn$
 SELECT s.anchor,s.remaining,r.rolvaliduntil,r.rolvaliduntil<=clock_timestamp()+interval '7 days'
 FROM public.fitpod_admin_password_rotation_state s
 JOIN pg_roles r ON r.rolname='fitpod_admin_password_runtime'
 WHERE s.singleton AND session_user='fitpod_admin_password_runtime'
   AND current_database()='fitpod_db' AND current_setting('neon.branch_id',true)='br-green-sunset-ao1gag58'
   AND r.rolcanlogin AND r.rolvaliduntil>clock_timestamp() AND r.rolvaliduntil<>'infinity'::timestamptz
   AND r.rolconnlimit=2 AND NOT(r.rolinherit OR r.rolsuper OR r.rolcreaterole OR r.rolcreatedb OR r.rolreplication OR r.rolbypassrls)
$fn$;

CREATE FUNCTION public.fitpod_admin_local_password_rotate(preimage text,replacement text)
RETURNS TABLE(anchor text,remaining integer,expires_at timestamptz)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $fn$
DECLARE st public.fitpod_admin_password_rotation_state%ROWTYPE;
DECLARE old_expiry timestamptz;
DECLARE new_expiry timestamptz;
BEGIN
 -- A database password alone is not sufficient to renew. The device must
 -- present the next unused hash-chain preimage, protected separately by DPAPI.
 IF session_user<>'fitpod_admin_password_runtime' OR current_database()<>'fitpod_db'
  OR current_setting('neon.branch_id',true) IS DISTINCT FROM 'br-green-sunset-ao1gag58'
  OR preimage IS NULL OR preimage !~ '^[a-f0-9]{64}$'
  OR replacement IS NULL OR replacement !~ '^[A-Za-z0-9_-]{43}$'
  OR current_setting('log_statement',true) IS DISTINCT FROM 'none'
  OR current_setting('log_min_duration_statement',true) IS DISTINCT FROM '-1'
  OR current_setting('log_min_duration_sample',true) IS DISTINCT FROM '-1'
  OR current_setting('log_transaction_sample_rate',true) IS DISTINCT FROM '0'
  OR current_setting('log_parameter_max_length_on_error',true) IS DISTINCT FROM '0'
  OR current_setting('log_duration',true) IS DISTINCT FROM 'off'
  OR coalesce(current_setting('pgaudit.log',true),'none') <> 'none'
 THEN RAISE EXCEPTION 'Rotation unavailable' USING ERRCODE='42501'; END IF;
 PERFORM pg_advisory_xact_lock(46190,2);
 SELECT s.* INTO st FROM public.fitpod_admin_password_rotation_state s WHERE s.singleton FOR UPDATE;
 IF NOT FOUND OR st.remaining<=0 OR
  encode(sha256(convert_to(preimage,'UTF8')),'hex') IS DISTINCT FROM st.anchor
 THEN RAISE EXCEPTION 'Rotation unavailable' USING ERRCODE='42501'; END IF;
 SELECT r.rolvaliduntil INTO old_expiry FROM pg_roles r WHERE r.rolname='fitpod_admin_password_runtime'
  AND r.rolcanlogin AND r.rolconnlimit=2
  AND NOT(r.rolinherit OR r.rolsuper OR r.rolcreaterole OR r.rolcreatedb OR r.rolreplication OR r.rolbypassrls);
 IF old_expiry IS NULL OR old_expiry<=clock_timestamp()
  OR old_expiry>clock_timestamp()+interval '7 days'
  OR EXISTS(SELECT FROM pg_stat_activity WHERE usename='fitpod_admin_password_runtime' AND pid<>pg_backend_pid())
  OR EXISTS(SELECT FROM pg_prepared_xacts WHERE database=current_database())
 THEN RAISE EXCEPTION 'Rotation unavailable' USING ERRCODE='42501'; END IF;
 new_expiry:=clock_timestamp()+interval '30 days';
 -- Fixed target only; no identifiers supplied by the caller. The caller
 -- stages a random replacement encrypted on its device before this call.
 -- Suppress DDL error context that could contain the replacement credential.
 BEGIN
  EXECUTE format('ALTER ROLE fitpod_admin_password_runtime PASSWORD %L VALID UNTIL %L',replacement,new_expiry);
 EXCEPTION WHEN OTHERS THEN
  RAISE EXCEPTION 'Rotation mutation failed' USING ERRCODE='P0001';
 END;
 UPDATE public.fitpod_admin_password_rotation_state s
  SET anchor=preimage,remaining=st.remaining-1,last_rotated_at=clock_timestamp()
  WHERE s.singleton;
 RETURN QUERY SELECT preimage,st.remaining-1,new_expiry;
END $fn$;
REVOKE ALL ON FUNCTION public.fitpod_admin_local_password_rotation_status(),
 public.fitpod_admin_local_password_rotate(text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.fitpod_admin_local_password_rotation_status(),
 public.fitpod_admin_local_password_rotate(text,text) TO fitpod_admin_password_runtime;

DO $post$
DECLARE w oid:='fitpod_admin_password_runtime'::regrole;
BEGIN
 IF NOT public.fitpod_admin_writer_isolated()
  OR has_table_privilege(w,'public.fitpod_admin_password_rotation_state','SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN')
  OR has_any_column_privilege(w,'public.fitpod_admin_password_rotation_state','SELECT,INSERT,UPDATE,REFERENCES')
  OR EXISTS(SELECT FROM pg_class c, LATERAL aclexplode(c.relacl) a
    WHERE c.oid='public.fitpod_admin_password_rotation_state'::regclass AND a.grantee<>c.relowner)
  OR EXISTS(SELECT FROM pg_proc p WHERE p.oid IN (
    'public.fitpod_admin_local_password_rotation_status()'::regprocedure,
    'public.fitpod_admin_local_password_rotate(text,text)'::regprocedure)
    AND (NOT p.prosecdef OR p.proowner<>'neondb_owner'::regrole
      OR p.proconfig IS DISTINCT FROM ARRAY['search_path=pg_catalog, pg_temp']
      OR NOT has_function_privilege(w,p.oid,'EXECUTE') OR has_function_privilege(w,p.oid,'EXECUTE WITH GRANT OPTION')
      OR EXISTS(SELECT FROM aclexplode(p.proacl) a WHERE a.grantee NOT IN(w,p.proowner))))
 THEN RAISE EXCEPTION 'Rotation boundary failed'; END IF;
END $post$;
COMMIT;
