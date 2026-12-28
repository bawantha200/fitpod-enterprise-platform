BEGIN;
SET LOCAL lock_timeout = '4s';
SELECT pg_advisory_xact_lock(46190, 5);
ALTER SCHEMA inventory RENAME TO m05_demo;
COMMIT;
