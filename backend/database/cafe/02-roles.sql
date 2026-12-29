-- DBA only. Set a generated login credential separately through protected provisioning.
BEGIN;
DO $target$
BEGIN
  IF current_database()<>'fitpod_db' OR current_setting('neon.branch_id',true)
    IS DISTINCT FROM 'br-green-sunset-ao1gag58' THEN
    RAISE EXCEPTION 'Unexpected development target';
  END IF;
END;
$target$;
CREATE ROLE fitpod_cafe_runtime LOGIN NOINHERIT;
CREATE ROLE fitpod_cafe_ledger NOLOGIN NOINHERIT;
COMMIT;
