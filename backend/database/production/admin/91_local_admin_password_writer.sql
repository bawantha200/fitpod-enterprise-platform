-- Separate LOCAL-only role for Super Admin own-account password changes.
-- No access to setup, account management, or direct data tables.
BEGIN;
SET LOCAL lock_timeout='4s';
SET LOCAL statement_timeout='30s';
SELECT pg_advisory_xact_lock(46190,1);
DO $guard$
BEGIN
 IF current_database()<>'fitpod_db' OR current_setting('neon.branch_id',true) IS DISTINCT FROM 'br-green-sunset-ao1gag58'
  OR current_user<>'neondb_owner' OR session_user<>current_user THEN RAISE EXCEPTION 'Wrong target'; END IF;
 IF NOT public.fitpod_admin_writer_isolated()
  OR EXISTS(SELECT FROM pg_roles WHERE rolname='fitpod_admin_password_runtime')
  OR to_regprocedure('public.fitpod_admin_local_password_authorize(uuid,uuid,text,text)') IS NOT NULL
  OR to_regprocedure('public.fitpod_admin_local_password_change(uuid,uuid,uuid,text)') IS NOT NULL
  OR to_regprocedure('public.fitpod_admin_change_own_password(uuid,uuid,uuid,text)') IS NULL
  OR to_regprocedure('public.fitpod_admin_setup_authorize(uuid,uuid,text,jsonb)') IS NULL
  OR EXISTS(SELECT FROM pg_stat_activity WHERE usename IN ('fitpod_admin_setup_runtime','fitpod_admin_password_runtime'))
  OR EXISTS(SELECT FROM pg_prepared_xacts WHERE database=current_database())
  THEN RAISE EXCEPTION 'Unexpected writer state'; END IF;
END $guard$;

CREATE ROLE fitpod_admin_password_runtime NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS CONNECTION LIMIT 2;
ALTER ROLE fitpod_admin_password_runtime SET search_path=pg_catalog,pg_temp;
GRANT USAGE ON SCHEMA public TO fitpod_admin_password_runtime;

-- The writer cannot choose an authorization intent other than changing its
-- authenticated actor's password. Reuse all migrated identity, session,
-- current-verifier, proof, atomic revocation and audit checks.
CREATE FUNCTION public.fitpod_admin_local_password_authorize(actor uuid,sid uuid,matched text,replacement_digest text)
RETURNS uuid LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $fn$
 SELECT CASE WHEN replacement_digest ~ '^[a-f0-9]{64}$' THEN
  public.fitpod_admin_setup_authorize(actor,sid,matched,
   jsonb_build_object('operation','change-own-password','verifierDigest',replacement_digest))
 ELSE NULL::uuid END
$fn$;
CREATE FUNCTION public.fitpod_admin_local_password_change(actor uuid,sid uuid,proof uuid,replacement_verifier text)
RETURNS boolean LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $fn$
 SELECT public.fitpod_admin_change_own_password(actor,sid,proof,replacement_verifier)
$fn$;
REVOKE ALL ON FUNCTION public.fitpod_admin_local_password_authorize(uuid,uuid,text,text),
 public.fitpod_admin_local_password_change(uuid,uuid,uuid,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.fitpod_admin_local_password_authorize(uuid,uuid,text,text),
 public.fitpod_admin_local_password_change(uuid,uuid,uuid,text) TO fitpod_admin_password_runtime;

DO $post$
DECLARE writer oid := 'fitpod_admin_password_runtime'::regrole;
BEGIN
 IF NOT public.fitpod_admin_writer_isolated()
 OR NOT EXISTS(SELECT FROM pg_roles r WHERE r.oid=writer AND NOT r.rolcanlogin AND r.rolconnlimit=2
  AND NOT (r.rolinherit OR r.rolsuper OR r.rolcreaterole OR r.rolcreatedb OR r.rolreplication OR r.rolbypassrls))
 OR EXISTS(SELECT FROM pg_auth_members m WHERE m.member=writer OR (m.roleid=writer AND NOT(
  m.member='neondb_owner'::regrole AND m.grantor=10 AND m.admin_option AND NOT m.inherit_option AND NOT m.set_option)))
 OR EXISTS(SELECT FROM pg_shdepend d WHERE d.refclassid='pg_authid'::regclass AND d.refobjid=writer AND d.deptype='o')
 OR has_database_privilege(writer,current_database(),'CREATE')
 OR EXISTS(SELECT FROM pg_namespace n WHERE n.nspname !~ '^pg_' AND n.nspname<>'information_schema' AND has_schema_privilege(writer,n.oid,'CREATE'))
 OR EXISTS(SELECT FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
  WHERE n.nspname !~ '^pg_' AND n.nspname<>'information_schema' AND c.relkind IN ('r','p','v','m','f','S')
  AND CASE WHEN c.relkind='S' THEN has_sequence_privilege(writer,c.oid,'USAGE,SELECT,UPDATE')
  ELSE has_table_privilege(writer,c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN')
    OR has_any_column_privilege(writer,c.oid,'SELECT,INSERT,UPDATE,REFERENCES') END)
 OR EXISTS(SELECT FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
  WHERE n.nspname !~ '^pg_' AND n.nspname<>'information_schema'
  AND p.oid NOT IN ('public.fitpod_admin_local_password_authorize(uuid,uuid,text,text)'::regprocedure,
   'public.fitpod_admin_local_password_change(uuid,uuid,uuid,text)'::regprocedure)
  AND ((p.prosecdef AND p.prorettype<>'trigger'::regtype AND has_function_privilege(writer,p.oid,'EXECUTE'))
    OR EXISTS(SELECT FROM aclexplode(p.proacl) a WHERE a.grantee=writer)))
 OR EXISTS(SELECT FROM pg_proc p WHERE p.oid IN ('public.fitpod_admin_local_password_authorize(uuid,uuid,text,text)'::regprocedure,
   'public.fitpod_admin_local_password_change(uuid,uuid,uuid,text)'::regprocedure)
  AND (NOT p.prosecdef OR p.proowner<>'neondb_owner'::regrole OR p.proconfig IS DISTINCT FROM ARRAY['search_path=pg_catalog, pg_temp']
   OR NOT has_function_privilege(writer,p.oid,'EXECUTE') OR has_function_privilege(writer,p.oid,'EXECUTE WITH GRANT OPTION')
   OR EXISTS(SELECT FROM aclexplode(p.proacl) a WHERE a.grantee NOT IN (writer,p.proowner))))
 THEN RAISE EXCEPTION 'Local writer isolation failed'; END IF;
END $post$;
COMMIT;
