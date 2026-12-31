BEGIN;
SET LOCAL lock_timeout='4s';
SELECT pg_advisory_xact_lock(46190,1);
DO $guard$
BEGIN
  IF current_database()<>'fitpod_db' OR current_setting('neon.branch_id',true) IS DISTINCT FROM 'br-green-sunset-ao1gag58'
     OR current_user<>'neondb_owner' OR session_user<>'neondb_owner' THEN
    RAISE EXCEPTION 'Wrong production target';
  END IF;
END
$guard$;

-- The trusted SQL role creator is the only permitted incoming edge.
CREATE FUNCTION public.fitpod_admin_writer_isolated()
RETURNS boolean LANGUAGE sql STABLE SET search_path=pg_catalog,pg_temp AS $fn$
  SELECT EXISTS (
    SELECT FROM pg_roles r
    WHERE r.rolname='fitpod_admin_setup_runtime' AND NOT r.rolcanlogin
      AND NOT (r.rolinherit OR r.rolsuper OR r.rolbypassrls OR r.rolcreatedb OR r.rolcreaterole OR r.rolreplication)
      AND NOT EXISTS (SELECT FROM pg_auth_members m WHERE m.member=r.oid)
      AND NOT EXISTS (SELECT FROM pg_auth_members m WHERE m.roleid=r.oid AND NOT (
        m.member='neondb_owner'::regrole AND m.grantor=10 AND m.admin_option AND NOT m.inherit_option AND NOT m.set_option))
      AND NOT EXISTS (SELECT FROM pg_shdepend d WHERE d.refclassid='pg_authid'::regclass
        AND d.refobjid=r.oid AND d.deptype='o')
      AND NOT has_database_privilege(r.oid,current_database(),'CREATE')
      AND has_schema_privilege(r.oid,'public','USAGE')
      AND NOT EXISTS (SELECT FROM pg_namespace n WHERE n.nspname !~ '^pg_' AND n.nspname<>'information_schema'
        AND has_schema_privilege(r.oid,n.oid,'CREATE'))
      AND NOT EXISTS (SELECT FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
        WHERE n.nspname !~ '^pg_' AND n.nspname<>'information_schema' AND c.relkind IN ('r','p','v','m','f','S')
          AND CASE WHEN c.relkind='S' THEN has_sequence_privilege(r.oid,c.oid,'USAGE,SELECT,UPDATE')
          ELSE has_table_privilege(r.oid,c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN')
            OR has_any_column_privilege(r.oid,c.oid,'SELECT,INSERT,UPDATE,REFERENCES') END)
      AND NOT has_function_privilege(r.oid,'public.fitpod_change_admin_role(uuid,uuid,text,text)','EXECUTE')
      AND NOT EXISTS (SELECT FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
        WHERE n.nspname !~ '^pg_' AND n.nspname<>'information_schema'
          AND p.prosecdef AND p.prorettype<>'trigger'::regtype
          AND has_function_privilege(r.oid,p.oid,'EXECUTE')
          AND NOT EXISTS (
            SELECT FROM unnest(ARRAY[
              'fitpod_admin_setup_actor(uuid,uuid)',
              'fitpod_admin_setup_authorize(uuid,uuid,text,jsonb)',
              'fitpod_admin_setup_issue(uuid,uuid,uuid,jsonb,bytea)',
              'fitpod_admin_setup_delivery(uuid,text)',
              'fitpod_admin_setup_status(uuid)',
              'fitpod_admin_setup_complete(bytea,text)',
              'fitpod_admin_lifecycle_apply(uuid,uuid,uuid,jsonb,bytea)',
              'fitpod_admin_reset_delivery(uuid,text)',
              'fitpod_admin_reset_complete(bytea,text)',
              'fitpod_admin_approval_change(uuid,uuid,uuid,jsonb,bytea)'
            ]) AS approved(signature) WHERE p.oid=to_regprocedure('public.'||approved.signature)))
  )
$fn$;
REVOKE ALL ON FUNCTION public.fitpod_admin_writer_isolated() FROM PUBLIC;

DO $prerequisites$
BEGIN
  IF NOT public.fitpod_admin_writer_isolated()
    OR EXISTS (SELECT FROM pg_default_acl WHERE defaclrole=current_user::regrole
      AND defaclobjtype IN ('r','f') AND defaclnamespace IN (0,'public'::regnamespace::oid))
    OR to_regclass('public.fitpod_administrator_audit_read') IS NULL
    OR NOT EXISTS (SELECT FROM public.fitpod_eligible_super_admins)
    OR has_function_privilege('fitpod_shared_runtime','public.fitpod_change_admin_role(uuid,uuid,text,text)','EXECUTE')
    OR has_function_privilege('fitpod_staff_app','public.fitpod_change_admin_role(uuid,uuid,text,text)','EXECUTE') THEN
    RAISE EXCEPTION 'Unreviewed setup prerequisites or legacy execution grants';
  END IF;
  IF (SELECT array_agg(p.code::text ORDER BY p.code COLLATE "C")
      FROM public.roles r JOIN public.role_permissions rp ON rp.role_id=r.id
      JOIN public.permissions p ON p.id=rp.permission_id
      WHERE r.code='SYSTEM_ADMIN' AND p.is_active AND NOT p.is_operationally_assignable AND p.module='admin')
      IS DISTINCT FROM ARRAY[
      'admin.booking_config.monitor',
      'admin.bookings.monitor',
      'admin.cafe_orders.monitor',
      'admin.inventory.monitor',
      'admin.pods.maintenance',
      'admin.pods.monitor',
      'admin.portal.access',
      'admin.system.events',
      'admin.system.health',
      'admin.system.integrations',
      'admin.system.settings'
      ]::text[]
    OR (SELECT array_agg(p.code::text ORDER BY p.code COLLATE "C")
      FROM public.roles r JOIN public.role_permissions rp ON rp.role_id=r.id
      JOIN public.permissions p ON p.id=rp.permission_id
      WHERE r.code='SUPER_ADMIN' AND p.is_active AND NOT p.is_operationally_assignable AND p.module='admin')
      IS DISTINCT FROM ARRAY[
      'admin.admin_membership.manage',
      'admin.audit_logs.read',
      'admin.booking_config.monitor',
      'admin.booking_config.publish',
      'admin.booking_config.read',
      'admin.booking_config.update',
      'admin.bookings.export',
      'admin.bookings.monitor',
      'admin.bookings.read',
      'admin.cafe_categories.create',
      'admin.cafe_categories.read',
      'admin.cafe_categories.remove',
      'admin.cafe_categories.set_active',
      'admin.cafe_categories.update',
      'admin.cafe_menu.create',
      'admin.cafe_menu.read',
      'admin.cafe_menu.remove',
      'admin.cafe_menu.set_availability',
      'admin.cafe_menu.update',
      'admin.cafe_orders.monitor',
      'admin.cafe_orders.read',
      'admin.cafe_refunds.refund',
      'admin.cafe_sales.read',
      'admin.chatbot.publish',
      'admin.chatbot.read',
      'admin.chatbot.update',
      'admin.cms.publish',
      'admin.cms.read',
      'admin.cms.update',
      'admin.inventory.monitor',
      'admin.payments.read',
      'admin.payments.refund',
      'admin.pods.maintenance',
      'admin.pods.monitor',
      'admin.pods.read',
      'admin.pods.update',
      'admin.portal.access',
      'admin.portal.full_access',
      'admin.pricing.read',
      'admin.pricing.update',
      'admin.promotions.read',
      'admin.promotions.update',
      'admin.roles.manage',
      'admin.roles.read',
      'admin.security.manage',
      'admin.staff_accounts.manage',
      'admin.staff_accounts.read',
      'admin.system.events',
      'admin.system.health',
      'admin.system.integrations',
      'admin.system.manage',
      'admin.system.settings',
      'admin.users.manage',
      'admin.users.read',
      'admin.wallets.read',
      'admin.wallets.update'
      ]::text[] THEN
    RAISE EXCEPTION 'Protected grants differ from the approved catalogue';
  END IF;
END
$prerequisites$;

CREATE TABLE public.fitpod_admin_setup_proof (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id uuid NOT NULL, session_id uuid NOT NULL, auth_version uuid NOT NULL,
  intent_digest bytea NOT NULL CHECK (octet_length(intent_digest)=32), expires_at timestamptz NOT NULL
);
CREATE INDEX fitpod_admin_setup_proof_expiry ON public.fitpod_admin_setup_proof(expires_at);
CREATE TABLE public.fitpod_admin_setup (
  user_id uuid PRIMARY KEY REFERENCES public.users(id),
  issuance_id uuid NOT NULL UNIQUE DEFAULT gen_random_uuid(),
  token_digest bytea UNIQUE CHECK (octet_length(token_digest)=32),
  expires_at timestamptz NOT NULL,
  delivery text NOT NULL CHECK (delivery IN ('unknown','accepted','failed')),
  activated_at timestamptz,
  CHECK ((activated_at IS NULL)=(token_digest IS NOT NULL))
);
CREATE TABLE public.fitpod_admin_setup_audit (
  correlation_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id uuid NOT NULL, target_id uuid NOT NULL,
  action text NOT NULL CHECK (action IN ('admin.system_created','admin.setup_reissued','admin.setup_completed')),
  reason text CHECK (reason IN ('Staff onboarding','Operational coverage','Setup link replacement')),
  occurred_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
REVOKE ALL ON public.fitpod_admin_setup_proof,public.fitpod_admin_setup,public.fitpod_admin_setup_audit
  FROM PUBLIC,fitpod_shared_runtime,fitpod_staff_app,fitpod_admin_setup_runtime;

CREATE FUNCTION public.fitpod_admin_setup_actor(actor uuid, sid uuid)
RETURNS TABLE(verifier text,auth_version uuid)
LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $fn$
  SELECT u.password_hash,sp.admin_auth_version
  FROM public.fitpod_eligible_super_admins e JOIN public.users u ON u.id=e.id
  JOIN public.staff_profiles sp ON sp.user_id=u.id JOIN public.staff_sessions s ON s.user_id=u.id
  WHERE u.id=actor AND s.id=sid AND s.portal='admin' AND s.role_at_issue='SUPER_ADMIN'
    AND s.revoked_at IS NULL AND s.idle_expires_at>clock_timestamp()
    AND EXISTS (SELECT FROM public.role_permissions rp JOIN public.permissions p ON p.id=rp.permission_id
      WHERE rp.role_id=sp.role_id AND p.code='admin.security.manage' AND p.is_active AND NOT p.is_operationally_assignable)
  FOR SHARE OF u,sp,s
$fn$;

CREATE FUNCTION public.fitpod_admin_setup_authorize(actor uuid,sid uuid,matched text,request jsonb)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $fn$
DECLARE proof uuid;
BEGIN
  DELETE FROM public.fitpod_admin_setup_proof WHERE expires_at<=clock_timestamp();
  INSERT INTO public.fitpod_admin_setup_proof(actor_id,session_id,auth_version,intent_digest,expires_at)
    SELECT actor,sid,auth_version,sha256(convert_to(request::text,'UTF8')),clock_timestamp()+interval '5 minutes'
    FROM public.fitpod_admin_setup_actor(actor,sid) WHERE verifier=matched
    RETURNING id INTO proof;
  RETURN proof;
END
$fn$;

CREATE FUNCTION public.fitpod_admin_setup_issue(actor uuid,sid uuid,proof uuid,request jsonb,digest bytea)
RETURNS TABLE(account_id uuid,issuance uuid,address text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $fn$
DECLARE subject uuid;
DECLARE profile uuid;
DECLARE protected_role uuid;
DECLARE recipient text;
DECLARE event text;
BEGIN
  PERFORM pg_advisory_xact_lock(46190,1);
  IF request->>'operation'='create' THEN
    -- Serialize normalized identifier checks with legacy writers, including deleted rows.
    LOCK TABLE public.users,public.staff_profiles IN SHARE ROW EXCLUSIVE MODE;
  END IF;
  DELETE FROM public.fitpod_admin_setup_proof p USING public.fitpod_admin_setup_actor(actor,sid) a
    WHERE p.id=proof AND p.actor_id=actor AND p.session_id=sid AND p.auth_version=a.auth_version
      AND p.intent_digest=sha256(convert_to(request::text,'UTF8')) AND p.expires_at>clock_timestamp();
  IF NOT FOUND THEN RETURN; END IF;
  IF digest IS NULL OR octet_length(digest)<>32 THEN RAISE EXCEPTION 'Invalid setup digest' USING ERRCODE='22023'; END IF;
  IF request->>'operation'='create' THEN
    IF NOT coalesce(length(request->>'name') BETWEEN 2 AND 150 AND length(request->>'email') BETWEEN 3 AND 254
       AND (request->>'email') ~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$'
       AND (request->>'employeeCode') ~ '^[A-Z0-9][A-Z0-9_-]{1,49}$'
       AND (request->>'reason') IN ('Staff onboarding','Operational coverage'),false) THEN
      RAISE EXCEPTION 'Invalid administrator details' USING ERRCODE='22023';
    END IF;
    recipient := lower(btrim(request->>'email'));
    IF EXISTS (SELECT FROM public.users u WHERE lower(btrim(u.email))=recipient)
      OR EXISTS (SELECT FROM public.staff_profiles sp WHERE upper(btrim(sp.employee_code))=request->>'employeeCode') THEN
      RAISE EXCEPTION 'Administrator identifiers already in use' USING ERRCODE='23505';
    END IF;
    SELECT r.id INTO STRICT protected_role FROM public.roles r
      WHERE r.code='SYSTEM_ADMIN' AND r.name=r.code AND r.is_system AND r.is_active;
    IF (SELECT count(*) FROM public.role_permissions rp JOIN public.permissions p ON p.id=rp.permission_id
        WHERE rp.role_id=protected_role AND p.is_active AND NOT p.is_operationally_assignable AND p.module='admin')<>11 THEN
      RAISE EXCEPTION 'Unexpected System Admin grants';
    END IF;
    INSERT INTO public.users(name,email,password_hash,user_type,account_status)
      VALUES (request->>'name',recipient,'!admin-setup-pending','STAFF','SUSPENDED') RETURNING id INTO subject;
    INSERT INTO public.staff_profiles(user_id,role_id,employee_code)
      VALUES (subject,protected_role,request->>'employeeCode') RETURNING id INTO profile;
    INSERT INTO public.staff_roles(staff_profile_id,role_id,assigned_by) VALUES (profile,protected_role,actor);
    event := 'admin.system_created';
  ELSIF request->>'operation'='reissue' AND request->>'reason'='Setup link replacement' THEN
    SELECT u.id,u.email INTO subject,recipient
    FROM public.fitpod_admin_setup c JOIN public.users u ON u.id=c.user_id
    JOIN public.staff_profiles sp ON sp.user_id=u.id JOIN public.roles r ON r.id=sp.role_id
    JOIN public.staff_roles sr ON sr.staff_profile_id=sp.id AND sr.role_id=r.id
    WHERE u.id=(request->>'target')::uuid AND u.id<>actor AND c.activated_at IS NULL
      AND u.user_type='STAFF' AND u.account_status='SUSPENDED' AND u.deleted_at IS NULL
      AND u.password_hash='!admin-setup-pending' AND r.code='SYSTEM_ADMIN' AND r.name=r.code
      AND r.is_system AND r.is_active
      AND (c.delivery<>'unknown' OR c.expires_at<=clock_timestamp()+interval '23 hours 59 minutes 30 seconds');
    IF NOT FOUND THEN RETURN; END IF;
    event := 'admin.setup_reissued';
  ELSE RETURN;
  END IF;
  INSERT INTO public.fitpod_admin_setup AS c(user_id,token_digest,expires_at,delivery)
    VALUES (subject,digest,clock_timestamp()+interval '24 hours','unknown')
    ON CONFLICT (user_id) DO UPDATE SET issuance_id=gen_random_uuid(),token_digest=EXCLUDED.token_digest,
      expires_at=EXCLUDED.expires_at,delivery='unknown'
    RETURNING c.user_id,c.issuance_id,recipient INTO account_id,issuance,address;
  INSERT INTO public.fitpod_admin_setup_audit(actor_id,target_id,action,reason)
    VALUES (actor,subject,event,request->>'reason');
  RETURN NEXT;
END
$fn$;

CREATE FUNCTION public.fitpod_admin_setup_delivery(issue uuid,outcome text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $fn$
BEGIN
  IF outcome NOT IN ('accepted','failed') THEN RETURN false; END IF;
  UPDATE public.fitpod_admin_setup SET delivery=outcome
    WHERE issuance_id=issue AND delivery='unknown' AND activated_at IS NULL;
  RETURN FOUND;
END
$fn$;

CREATE FUNCTION public.fitpod_admin_setup_status(subject uuid)
RETURNS TABLE(status text,delivery text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $fn$
  SELECT CASE WHEN c.activated_at IS NOT NULL THEN 'COMPLETE'
    WHEN c.expires_at<=statement_timestamp() THEN 'EXPIRED' ELSE 'PENDING' END,c.delivery
  FROM public.fitpod_admin_setup c WHERE c.user_id=subject
$fn$;

CREATE FUNCTION public.fitpod_admin_setup_complete(digest bytea,verifier text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $fn$
DECLARE subject uuid;
BEGIN
  IF verifier IS NULL OR verifier !~ '^[$]2[aby][$]10[$][./A-Za-z0-9]{53}$' THEN RETURN false; END IF;
  PERFORM pg_advisory_xact_lock(46190,1);
  UPDATE public.fitpod_admin_setup c SET activated_at=clock_timestamp(),token_digest=NULL
    WHERE c.token_digest=digest AND c.expires_at>clock_timestamp() AND c.delivery='accepted' AND c.activated_at IS NULL
    RETURNING c.user_id INTO subject;
  IF NOT FOUND THEN RETURN false; END IF;
  UPDATE public.users u SET password_hash=verifier,account_status='ACTIVE',updated_at=clock_timestamp()
    WHERE u.id=subject AND u.user_type='STAFF' AND u.account_status='SUSPENDED' AND u.deleted_at IS NULL
      AND u.password_hash='!admin-setup-pending' AND EXISTS (
        SELECT FROM public.staff_profiles sp JOIN public.roles r ON r.id=sp.role_id
        JOIN public.staff_roles sr ON sr.staff_profile_id=sp.id AND sr.role_id=r.id
        WHERE sp.user_id=u.id AND r.code='SYSTEM_ADMIN' AND r.name=r.code AND r.is_system AND r.is_active
          AND (SELECT count(*) FROM public.role_permissions rp JOIN public.permissions p ON p.id=rp.permission_id
            WHERE rp.role_id=r.id AND p.is_active AND NOT p.is_operationally_assignable AND p.module='admin')=11
      );
  IF NOT FOUND THEN RAISE EXCEPTION 'Setup account changed' USING ERRCODE='23514'; END IF;
  INSERT INTO public.fitpod_admin_setup_audit(actor_id,target_id,action) VALUES (subject,subject,'admin.setup_completed');
  RETURN true;
END
$fn$;

-- Protect direct table writes from legacy application runtimes. The dedicated
-- login can reach these tables only through the restricted setup functions.
CREATE FUNCTION public.fitpod_admin_setup_guard_writes()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $fn$
DECLARE old_row jsonb;
DECLARE new_row jsonb;
BEGIN
  IF session_user NOT IN ('neondb_owner','fitpod_admin_setup_runtime') THEN
    IF TG_OP<>'INSERT' THEN old_row := to_jsonb(OLD); END IF;
    IF TG_OP<>'DELETE' THEN new_row := to_jsonb(NEW); END IF;
    IF (TG_TABLE_NAME='users' AND EXISTS (
      SELECT FROM public.staff_profiles sp JOIN public.roles r ON r.id=sp.role_id
      WHERE sp.user_id IN ((old_row->>'id')::uuid,(new_row->>'id')::uuid)
        AND r.code IN ('SUPER_ADMIN','SYSTEM_ADMIN')
    )) OR (TG_TABLE_NAME IN ('staff_profiles','staff_roles','role_permissions') AND EXISTS (
      SELECT FROM public.roles r WHERE r.id IN ((old_row->>'role_id')::uuid,(new_row->>'role_id')::uuid)
      AND r.code IN ('SUPER_ADMIN','SYSTEM_ADMIN')
    )) OR (TG_TABLE_NAME='staff_roles' AND EXISTS (
      SELECT FROM public.staff_profiles sp JOIN public.roles r ON r.id=sp.role_id
      WHERE sp.id IN ((old_row->>'staff_profile_id')::uuid,(new_row->>'staff_profile_id')::uuid)
        AND r.code IN ('SUPER_ADMIN','SYSTEM_ADMIN')
    )) OR (TG_TABLE_NAME='roles' AND (
      old_row->>'code' IN ('SUPER_ADMIN','SYSTEM_ADMIN') OR new_row->>'code' IN ('SUPER_ADMIN','SYSTEM_ADMIN')
    )) OR (TG_TABLE_NAME='permissions' AND (
      old_row->>'code' LIKE 'admin.%' OR new_row->>'code' LIKE 'admin.%'
    )) THEN
      RAISE EXCEPTION 'Protected administrator write denied' USING ERRCODE='42501';
    END IF;
  END IF;
  IF TG_OP='DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END
$fn$;
REVOKE ALL ON FUNCTION public.fitpod_admin_setup_guard_writes() FROM PUBLIC;
CREATE TRIGGER fitpod_admin_setup_guard BEFORE UPDATE OR DELETE ON public.users
  FOR EACH ROW EXECUTE FUNCTION public.fitpod_admin_setup_guard_writes();
CREATE TRIGGER fitpod_admin_setup_guard BEFORE INSERT OR UPDATE OR DELETE ON public.staff_profiles
  FOR EACH ROW EXECUTE FUNCTION public.fitpod_admin_setup_guard_writes();
CREATE TRIGGER fitpod_admin_setup_guard BEFORE INSERT OR UPDATE OR DELETE ON public.staff_roles
  FOR EACH ROW EXECUTE FUNCTION public.fitpod_admin_setup_guard_writes();
CREATE TRIGGER fitpod_admin_setup_guard BEFORE INSERT OR UPDATE OR DELETE ON public.roles
  FOR EACH ROW EXECUTE FUNCTION public.fitpod_admin_setup_guard_writes();
CREATE TRIGGER fitpod_admin_setup_guard BEFORE INSERT OR UPDATE OR DELETE ON public.role_permissions
  FOR EACH ROW EXECUTE FUNCTION public.fitpod_admin_setup_guard_writes();
CREATE TRIGGER fitpod_admin_setup_guard BEFORE INSERT OR UPDATE OR DELETE ON public.permissions
  FOR EACH ROW EXECUTE FUNCTION public.fitpod_admin_setup_guard_writes();

CREATE VIEW public.fitpod_admin_setup_status_read WITH (security_barrier=true) AS
  SELECT c.user_id,
    CASE WHEN c.activated_at IS NOT NULL THEN 'COMPLETE'
      WHEN c.expires_at<=statement_timestamp() THEN 'EXPIRED' ELSE 'PENDING' END AS status,
    c.delivery
  FROM public.fitpod_admin_setup c;
REVOKE ALL ON public.fitpod_admin_setup_status_read FROM PUBLIC;
GRANT SELECT ON public.fitpod_admin_setup_status_read TO fitpod_shared_runtime;

CREATE VIEW public.fitpod_admin_setup_audit_read WITH (security_barrier=true) AS
  SELECT actor_id,target_id,action,occurred_at,correlation_id FROM public.fitpod_admin_setup_audit;
REVOKE ALL ON public.fitpod_admin_setup_audit_read FROM PUBLIC;
GRANT SELECT ON public.fitpod_admin_setup_audit_read TO fitpod_shared_runtime;
REVOKE ALL ON FUNCTION public.fitpod_admin_setup_actor(uuid,uuid),
  public.fitpod_admin_setup_authorize(uuid,uuid,text,jsonb),public.fitpod_admin_setup_issue(uuid,uuid,uuid,jsonb,bytea),
  public.fitpod_admin_setup_delivery(uuid,text),public.fitpod_admin_setup_status(uuid),
  public.fitpod_admin_setup_complete(bytea,text) FROM PUBLIC,fitpod_shared_runtime,fitpod_staff_app;
GRANT EXECUTE ON FUNCTION public.fitpod_admin_setup_actor(uuid,uuid),
  public.fitpod_admin_setup_authorize(uuid,uuid,text,jsonb),public.fitpod_admin_setup_issue(uuid,uuid,uuid,jsonb,bytea),
  public.fitpod_admin_setup_delivery(uuid,text),public.fitpod_admin_setup_status(uuid),
  public.fitpod_admin_setup_complete(bytea,text) TO fitpod_admin_setup_runtime;
COMMIT;





