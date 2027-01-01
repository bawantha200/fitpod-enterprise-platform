BEGIN;
SET LOCAL lock_timeout = '4s';
SET LOCAL statement_timeout = '30s';
DO $target$
BEGIN
  IF ((current_database()='postgres' AND current_user='fitpod_fixture'
         AND inet_server_addr()='127.0.0.1'::inet)
      OR (current_database()='fitpod_db' AND session_user=current_user AND current_user='neondb_owner'
         AND current_setting('neon.branch_id',true)='br-green-sunset-ao1gag58'
         AND current_setting('fitpod.team_integration_approval',true)='retire-legacy-admin')) IS NOT TRUE THEN
    RAISE EXCEPTION 'Wrong target, owner or approval';
  END IF;
END $target$;

SELECT pg_advisory_xact_lock(46190,1);
LOCK TABLE public.roles,public.staff_profiles,public.staff_roles,public.role_permissions,public.staff_sessions
  IN SHARE ROW EXCLUSIVE MODE;

DO $preflight$
DECLARE legacy_id uuid;
BEGIN
  SELECT id INTO STRICT legacy_id FROM public.roles
    WHERE code='ADMIN' AND name='ADMIN' AND is_system AND is_active;
  IF NOT EXISTS (SELECT FROM public.fitpod_eligible_super_admins)
    OR EXISTS (SELECT FROM public.staff_profiles WHERE role_id=legacy_id)
    OR EXISTS (SELECT FROM public.staff_roles WHERE role_id=legacy_id)
    OR EXISTS (SELECT FROM public.role_permissions WHERE role_id=legacy_id)
    OR EXISTS (SELECT FROM public.staff_sessions
      WHERE role_at_issue='ADMIN' AND revoked_at IS NULL AND idle_expires_at > clock_timestamp()) THEN
    RAISE EXCEPTION 'Legacy ADMIN still has live dependencies or no eligible Super Admin exists';
  END IF;
END $preflight$;

-- Execute the one retirement with a transaction-local replacement of the existing
-- trigger function. Restore its original definition before the transaction commits.
ALTER TABLE public.roles DROP CONSTRAINT roles_admin_metadata_check;
ALTER TABLE public.roles ADD CONSTRAINT roles_admin_metadata_check CHECK (
  (code='ADMIN')=(name='ADMIN') AND (code<>'ADMIN' OR is_system)
);
DO $retire$
DECLARE original text; retirement text;
BEGIN
  SELECT pg_get_functiondef('public.staff_management_guard_anchor()'::regprocedure) INTO STRICT original;
  IF strpos(original, 'ELSIF OLD.code IN (''ADMIN'',''SUPER_ADMIN'',''SYSTEM_ADMIN'') THEN')=0 OR
     strpos(original, 'At least one eligible Super Admin is required')=0 THEN
    RAISE EXCEPTION 'Unexpected administrator anchor guard';
  END IF;
  retirement := replace(original,
    'ELSIF OLD.code IN (''ADMIN'',''SUPER_ADMIN'',''SYSTEM_ADMIN'') THEN',
    'ELSIF OLD.code=''ADMIN'' AND TG_OP=''UPDATE'' AND OLD.is_active AND NOT NEW.is_active
      AND NEW.code=OLD.code AND NEW.name=OLD.name AND NEW.is_system=OLD.is_system
      AND session_user IN (''neondb_owner'',''fitpod_fixture'')
      AND current_setting(''fitpod.team_integration_approval'',true)=''retire-legacy-admin''
    THEN RETURN NEW;
    ELSIF OLD.code IN (''ADMIN'',''SUPER_ADMIN'',''SYSTEM_ADMIN'') THEN');
  PERFORM set_config('fitpod.team_integration_approval','retire-legacy-admin',true);
  EXECUTE retirement;
  UPDATE public.roles SET is_active=false,deactivated_at=clock_timestamp(),updated_at=clock_timestamp() WHERE code='ADMIN';
  IF NOT FOUND OR NOT EXISTS (SELECT FROM public.fitpod_eligible_super_admins) THEN
    RAISE EXCEPTION 'Legacy ADMIN retirement verification failed';
  END IF;
  EXECUTE original;
END $retire$;
COMMIT;
