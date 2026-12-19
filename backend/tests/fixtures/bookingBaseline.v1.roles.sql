-- Apply once on a clean dedicated project as the database owner.
-- Set passwords out of band before opening either LOGIN connection.
BEGIN;

CREATE ROLE fitpod_booking_setup LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
CREATE ROLE fitpod_booking_runner LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;

DO $$
BEGIN
  EXECUTE format('REVOKE ALL ON DATABASE %I FROM PUBLIC', current_database());
  EXECUTE format('GRANT CONNECT ON DATABASE %I TO fitpod_booking_setup', current_database());
  EXECUTE format('GRANT CONNECT, CREATE ON DATABASE %I TO fitpod_booking_runner', current_database());
END
$$;

REVOKE ALL ON SCHEMA public FROM PUBLIC;
GRANT USAGE, CREATE ON SCHEMA public TO fitpod_booking_setup;
GRANT USAGE ON SCHEMA public TO fitpod_booking_runner;

COMMIT;
