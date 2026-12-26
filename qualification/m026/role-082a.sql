-- Owner-operated psql only. Use -X and verify-full. No fixture or application DDL.
\set ON_ERROR_STOP on
SELECT :'action' = 'create' AS creating, :'action' = 'cleanup' AS cleaning,
       :'action' = 'verify' AS checking \gset
\if :checking
BEGIN READ ONLY;
\else
BEGIN;
\endif
SET LOCAL search_path = pg_catalog;
SET LOCAL lock_timeout = '5s';
SELECT set_config('fitpod.expected_host', :'HOST', true);
DO $guard$
BEGIN
  IF current_database() <> 'fitpod_db'
     OR current_setting('neon.branch_id',true) IS DISTINCT FROM 'br-dark-waterfall-aos7ndjd'
     OR current_setting('fitpod.expected_host') <> 'ep-damp-dawn-ao6lvqmh.c-2.ap-southeast-1.aws.neon.tech'
     OR NOT EXISTS (SELECT FROM pg_stat_ssl WHERE pid=pg_backend_pid() AND ssl)
     OR session_user <> current_user THEN
    RAISE EXCEPTION 'Unexpected qualification connection';
  END IF;
END
$guard$;
\if :checking
DO $$ BEGIN
  IF session_user <> 'fitpod_m026_it' THEN RAISE EXCEPTION 'Use the qualification login'; END IF;
END $$;
\else
DO $$ BEGIN
  IF session_user <> 'neondb_owner' THEN RAISE EXCEPTION 'Unexpected operator'; END IF;
END $$;
\endif

\if :creating
-- CREATE ROLE fails on collision. Do not adopt an existing role.
CREATE ROLE fitpod_m026_it NOLOGIN NOINHERIT NOCREATEDB NOCREATEROLE CONNECTION LIMIT 6;
GRANT CONNECT, CREATE ON DATABASE fitpod_db TO fitpod_m026_it;
GRANT USAGE ON SCHEMA public TO fitpod_m026_it;
GRANT SELECT ON TABLE
  public.booking_settings,
  public.booking_durations,
  public.operating_hours,
  public.cleaning_windows,
  public.booking_schedule_exceptions,
  public.booking_pricing_rules,
  public.users,
  public.customer_profiles,
  public.wallets,
  public.payments,
  public.wallet_transactions,
  public.pods,
  public.bookings,
  public.booking_participants,
  public.booking_price_breakdowns,
  public.booking_passcodes,
  public.customer_friend_requests
TO fitpod_m026_it;
ALTER ROLE fitpod_m026_it IN DATABASE fitpod_db SET search_path = pg_catalog;
SELECT (clock_timestamp()+interval '4 hours')::text AS expiry \gset
SET LOCAL password_encryption = 'scram-sha-256';
\password fitpod_m026_it
ALTER ROLE fitpod_m026_it LOGIN VALID UNTIL :'expiry';
\elif :cleaning
SELECT set_config('fitpod.role_oid', :'role_oid', true);
DO $cleanup$
DECLARE target oid := 'fitpod_m026_it'::regrole;
BEGIN
  IF target <> current_setting('fitpod.role_oid')::oid
     OR EXISTS (SELECT FROM pg_stat_activity WHERE usesysid=target)
     OR EXISTS (SELECT FROM pg_namespace WHERE nspowner=target)
     OR EXISTS (SELECT FROM pg_class WHERE relowner=target) THEN
    RAISE EXCEPTION 'Unexpected role, active sessions or leftover objects. Investigate before cleanup.';
  END IF;
END
$cleanup$;
ALTER ROLE fitpod_m026_it NOLOGIN;
REVOKE SELECT ON TABLE
  public.booking_settings,
  public.booking_durations,
  public.operating_hours,
  public.cleaning_windows,
  public.booking_schedule_exceptions,
  public.booking_pricing_rules,
  public.users,
  public.customer_profiles,
  public.wallets,
  public.payments,
  public.wallet_transactions,
  public.pods,
  public.bookings,
  public.booking_participants,
  public.booking_price_breakdowns,
  public.booking_passcodes,
  public.customer_friend_requests
FROM fitpod_m026_it;
REVOKE USAGE ON SCHEMA public FROM fitpod_m026_it;
REVOKE CONNECT, CREATE ON DATABASE fitpod_db FROM fitpod_m026_it;
DROP ROLE fitpod_m026_it;
\elif :checking
\echo Verifying effective privileges
\else
DO $$ BEGIN RAISE EXCEPTION 'Expected create, verify or cleanup'; END $$;
\endif

\if :cleaning
SELECT to_regrole('fitpod_m026_it') IS NULL AS removed;
\else
DO $verify$
DECLARE target oid := 'fitpod_m026_it'::regrole;
BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE oid=target AND rolcanlogin AND NOT rolinherit
      AND NOT (rolsuper OR rolcreatedb OR rolcreaterole OR rolbypassrls OR rolreplication)
      AND rolconnlimit=6 AND rolvaliduntil > now() AND rolvaliduntil <= clock_timestamp()+interval '4 hours')
    OR EXISTS (SELECT FROM pg_auth_members WHERE member=target)
    OR NOT has_database_privilege(target,current_database(),'CREATE')
    OR NOT has_database_privilege(target,current_database(),'CONNECT')
    OR NOT has_schema_privilege(target,'public','USAGE')
    OR EXISTS (SELECT FROM pg_namespace WHERE nspowner<>target AND has_schema_privilege(target,oid,'CREATE'))
    OR EXISTS (SELECT FROM pg_class WHERE relnamespace='public'::regnamespace AND relkind IN ('r','p','v','f')
        AND (has_table_privilege(target,oid,'INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
          OR has_any_column_privilege(target,oid,'INSERT,UPDATE,REFERENCES')))
    OR EXISTS (SELECT FROM unnest(ARRAY['public.booking_settings',
      'public.booking_durations',
      'public.operating_hours',
      'public.cleaning_windows',
      'public.booking_schedule_exceptions',
      'public.booking_pricing_rules',
      'public.users',
      'public.customer_profiles',
      'public.wallets',
      'public.payments',
      'public.wallet_transactions',
      'public.pods',
      'public.bookings',
      'public.booking_participants',
      'public.booking_price_breakdowns',
      'public.booking_passcodes',
      'public.customer_friend_requests']) t(name)
        WHERE NOT has_table_privilege(target,t.name,'SELECT'))
  THEN RAISE EXCEPTION 'Unsafe or missing privileges. Stop without changing inherited grants.'; END IF;
END
$verify$;
SELECT oid AS role_oid,rolname,rolvaliduntil,rolconnlimit FROM pg_roles WHERE rolname='fitpod_m026_it';
\endif
COMMIT;
