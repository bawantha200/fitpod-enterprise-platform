-- Disposable PostgreSQL only. Pending owner review. NOT approved for Neon.
BEGIN;
DO $$ BEGIN
 IF current_database() <> 'postgres' OR session_user <> 'fitpod_fixture'
    OR inet_server_addr() IS DISTINCT FROM '127.0.0.1'::inet
    OR current_setting('neon.branch_id',true) IS NOT NULL THEN
   RAISE EXCEPTION 'Disposable access fixture required';
 END IF;
END $$;
SET LOCAL ROLE fitpod_access_executor;
CREATE TABLE fitpod_access.booking_access_provisions (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 booking_id uuid NOT NULL REFERENCES public.booking_passcodes(booking_id) ON DELETE RESTRICT,
 generation integer NOT NULL CHECK(generation>0),
 provider text NOT NULL DEFAULT 'MOCK' CHECK(provider='MOCK'),
 device_reference varchar(150) NOT NULL CHECK(device_reference ~ '^mock:[a-zA-Z0-9_-]{1,64}$'),
 provider_credential_ref text CHECK(provider_credential_ref ~ '^mock:[a-f0-9-]{36}$'),
 desired_state text NOT NULL DEFAULT 'AUTHORIZED' CHECK(desired_state IN ('AUTHORIZED','REVOKED')),
 provider_state text NOT NULL DEFAULT 'REQUESTED' CHECK(provider_state IN
 ('REQUESTED','PROVISIONING','PROVISIONED','CREATE_UNKNOWN','CREATE_FAILED','NOT_INSTALLED',
 'REVOCATION_PENDING','REVOKING','REVOKE_UNKNOWN','REVOKE_FAILED','REVOKED','EXPIRED')),
 operation_key uuid NOT NULL UNIQUE DEFAULT gen_random_uuid(),
 attempt_count integer NOT NULL DEFAULT 0 CHECK(attempt_count>=0),
 next_attempt_at timestamptz DEFAULT clock_timestamp(),
 lease_token uuid, lease_until timestamptz,
 lease_task text CHECK(lease_task IN ('create','check_create','revoke','check_revoke')),
 CHECK((lease_task IS NULL)=(lease_token IS NULL)),
 last_error_code text CHECK(last_error_code IN ('NOT_SENT','REJECTED','UNKNOWN','LEASE_EXPIRED')),
 last_verified_at timestamptz,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 UNIQUE(booking_id,generation), UNIQUE(id,booking_id),
 CHECK((lease_token IS NULL)=(lease_until IS NULL)),
 CHECK(lease_token IS NULL OR provider_state IN ('PROVISIONING','REVOKING')),
 CHECK(provider_state NOT IN ('REVOCATION_PENDING','REVOKING','REVOKE_UNKNOWN','REVOKE_FAILED','REVOKED','NOT_INSTALLED')
       OR desired_state='REVOKED'),
 CHECK(provider_state NOT IN ('PROVISIONED','REQUESTED') OR desired_state='AUTHORIZED'),
 CHECK(provider_state NOT IN ('PROVISIONED','REVOCATION_PENDING','REVOKING','REVOKE_UNKNOWN','REVOKE_FAILED')
       OR provider_credential_ref IS NOT NULL)
);
CREATE UNIQUE INDEX access_one_unresolved ON fitpod_access.booking_access_provisions(booking_id)
 WHERE provider_state NOT IN ('EXPIRED','REVOKED','NOT_INSTALLED','CREATE_FAILED');
CREATE UNIQUE INDEX access_provider_ref ON fitpod_access.booking_access_provisions(provider,device_reference,provider_credential_ref)
 WHERE provider_credential_ref IS NOT NULL;
CREATE INDEX access_due ON fitpod_access.booking_access_provisions(next_attempt_at) WHERE next_attempt_at IS NOT NULL;
CREATE INDEX access_lease ON fitpod_access.booking_access_provisions(lease_until) WHERE lease_until IS NOT NULL;
CREATE INDEX access_device ON fitpod_access.booking_access_provisions(device_reference);
COMMIT;
