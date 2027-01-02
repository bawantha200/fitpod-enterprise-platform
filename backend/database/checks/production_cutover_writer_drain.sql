-- Run as the maintenance owner on every production compute after admission is
-- closed and all application/worker processes have stopped. Counts alone do not fence ingress.
BEGIN READ ONLY;
DO $drain$
BEGIN
  IF current_database() IS DISTINCT FROM 'fitpod_db'
     OR current_setting('neon.project_id', true) IS DISTINCT FROM 'young-morning-07785860'
     OR current_setting('neon.branch_id', true) IS DISTINCT FROM 'br-green-sunset-ao1gag58'
     OR current_user IS DISTINCT FROM 'neondb_owner' OR session_user IS DISTINCT FROM current_user THEN
    RAISE EXCEPTION 'Unexpected production writer-drain target or login';
  END IF;
  IF EXISTS (SELECT FROM pg_stat_activity WHERE datname=current_database() AND pid<>pg_backend_pid())
    OR EXISTS (SELECT FROM pg_prepared_xacts WHERE database=current_database()) THEN
    RAISE EXCEPTION 'Writer drain unverified. Other sessions, workers or prepared transactions remain';
  END IF;
END $drain$;
SELECT clock_timestamp() AS checked_utc, pg_current_wal_lsn() AS checked_lsn,
       current_setting('neon.branch_id') AS source_branch;
COMMIT;
