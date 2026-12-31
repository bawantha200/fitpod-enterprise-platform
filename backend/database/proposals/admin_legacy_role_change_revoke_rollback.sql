BEGIN;
DO $guard$
BEGIN
  IF current_database() <> 'fitpod_db'
     OR current_setting('neon.branch_id', true) IS DISTINCT FROM 'br-late-frost-aowmpi1h'
     OR current_user <> 'neondb_owner' OR session_user <> 'neondb_owner' THEN
    RAISE EXCEPTION 'Wrong qualification database, branch or execution role';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_proc
    WHERE oid = pg_catalog.to_regprocedure('public.fitpod_change_admin_role(uuid,uuid,text,text)')
      AND proowner = 'neondb_owner'::regrole
      AND prosecdef
      AND proconfig = ARRAY['search_path=pg_catalog, pg_temp']
      AND proacl::text = '{neondb_owner=X/neondb_owner}'
  ) THEN
    RAISE EXCEPTION 'Unexpected protected role-change function or grants';
  END IF;
END
$guard$;
GRANT EXECUTE ON FUNCTION public.fitpod_change_admin_role(uuid,uuid,text,text)
  TO fitpod_shared_runtime;
COMMIT;
