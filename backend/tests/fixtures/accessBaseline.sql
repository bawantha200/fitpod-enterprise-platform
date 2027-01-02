-- Synthetic projection of the Phase 09.2 catalog. No production rows or connection settings.
CREATE ROLE fitpod_booking_v4;
CREATE ROLE fitpod_shared_runtime;
CREATE ROLE fitpod_booking_publisher;
CREATE ROLE fitpod_cafe_runtime;

CREATE TABLE customer_profiles(id uuid PRIMARY KEY, phone text);
CREATE TABLE pods(id uuid PRIMARY KEY, tuya_device_id varchar(150) UNIQUE, deleted_at timestamptz, status text NOT NULL DEFAULT 'AVAILABLE');
CREATE TABLE booking_configuration_revisions(revision_number bigint PRIMARY KEY,event_type text,activates_at timestamptz);
INSERT INTO booking_configuration_revisions VALUES(1,'BASELINE','2020-01-01T00:00:00Z');

CREATE TABLE bookings (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), customer_id uuid NOT NULL REFERENCES customer_profiles,
 staff_id uuid, pod_id uuid NOT NULL REFERENCES pods, booking_type varchar(20) NOT NULL CHECK(booking_type IN ('SOLO','SHARED')),
 start_time timestamptz NOT NULL, end_time timestamptz NOT NULL, hold_expires_at timestamptz,
 total_amount numeric(10,2) NOT NULL CHECK(total_amount>=0),
 payment_status varchar(20) NOT NULL DEFAULT 'PENDING' CHECK(payment_status IN ('PENDING','PARTIAL','COMPLETED','FAILED')),
 status varchar(20) NOT NULL DEFAULT 'ACTIVE' CHECK(status IN ('PENDING','CONFIRMED','COMPLETED','CANCELLED','EXPIRED')),
 cancelled_at timestamptz, cancellation_reason text,deleted_at timestamptz,
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
 occupied_until timestamptz, paid_cancellation_window_minutes_snapshot integer,
 configuration_decided_at timestamptz, configuration_revision bigint REFERENCES booking_configuration_revisions,
 CHECK(end_time>start_time)
);
CREATE TABLE booking_passcodes (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),booking_id uuid NOT NULL UNIQUE REFERENCES bookings ON DELETE CASCADE,
 passcode_hash text NOT NULL, valid_from timestamptz NOT NULL, valid_until timestamptz NOT NULL,
 status varchar(20) NOT NULL DEFAULT 'ACTIVE' CHECK(status IN ('ACTIVE','EXPIRED','REVOKED')),
 created_at timestamptz NOT NULL DEFAULT now(),passcode_ciphertext text,passcode_iv text,passcode_auth_tag text,
 CHECK(valid_until>valid_from)
);
CREATE TABLE access_logs (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),booking_id uuid NOT NULL REFERENCES bookings,
 customer_id uuid NOT NULL REFERENCES customer_profiles,access_time timestamptz NOT NULL DEFAULT now(),
 access_result varchar(20) NOT NULL CHECK(access_result IN ('SUCCESS','FAILED')),
 access_method varchar(30) NOT NULL DEFAULT 'TUYA_SMART_LOCK'
);
CREATE INDEX idx_access_logs_booking ON access_logs(booking_id);
CREATE INDEX idx_access_logs_customer ON access_logs(customer_id);
CREATE TABLE booking_participants (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), booking_id uuid NOT NULL REFERENCES bookings ON DELETE CASCADE,
 customer_id uuid NOT NULL REFERENCES customer_profiles,split_amount numeric(10,2) NOT NULL DEFAULT 0 CHECK(split_amount>=0),
 status varchar(20) NOT NULL DEFAULT 'PENDING' CHECK(status IN ('PENDING','ACCEPTED','DECLINED','EXPIRED','PAID')),
 created_at timestamptz NOT NULL DEFAULT now(),accepted_at timestamptz, UNIQUE(booking_id,customer_id)
);
CREATE TABLE payments (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),booking_id uuid REFERENCES bookings,cafe_order_id uuid,
 customer_id uuid NOT NULL REFERENCES customer_profiles,payment_type varchar(20) NOT NULL,
 amount numeric(10,2) NOT NULL CHECK(amount>0),payment_gateway varchar(20) NOT NULL,
 gateway_transaction_id varchar(255) UNIQUE,merchant_order_id varchar(255) UNIQUE,
 status varchar(20) NOT NULL DEFAULT 'PENDING',paid_at timestamptz,created_at timestamptz NOT NULL DEFAULT now(),
 cancelled_at timestamptz,request_key uuid CHECK(request_key IS NULL OR payment_type='TOPUP')
);
CREATE TABLE wallets(id uuid PRIMARY KEY,customer_id uuid REFERENCES customer_profiles,balance numeric,updated_at timestamptz);
CREATE TABLE wallet_transactions(id uuid PRIMARY KEY,reference_id uuid,amount numeric);
CREATE TABLE booking_payment_refunds(id uuid PRIMARY KEY,booking_id uuid REFERENCES bookings);
CREATE TABLE group_booking_workflows(booking_id uuid PRIMARY KEY REFERENCES bookings);
CREATE TABLE booking_price_breakdowns(booking_id uuid REFERENCES bookings);
GRANT SELECT ON bookings,booking_participants,booking_passcodes,payments,pods,wallets,wallet_transactions,
 booking_payment_refunds,booking_configuration_revisions TO fitpod_shared_runtime;
GRANT INSERT,UPDATE ON pods TO fitpod_shared_runtime;
GRANT INSERT(customer_id,balance) ON wallets TO fitpod_shared_runtime;
GRANT SELECT ON bookings,booking_passcodes,payments,booking_configuration_revisions TO fitpod_booking_publisher;
GRANT INSERT(revision_number,event_type,activates_at) ON booking_configuration_revisions TO fitpod_booking_publisher;
GRANT SELECT ON bookings,pods,payments,wallets,booking_configuration_revisions TO fitpod_booking_v4;
GRANT UPDATE(hold_expires_at,payment_status,status,cancelled_at,cancellation_reason,updated_at) ON bookings TO fitpod_booking_v4;
GRANT UPDATE(id) ON pods TO fitpod_booking_v4;
GRANT SELECT,INSERT,UPDATE(split_amount,status,accepted_at) ON booking_participants TO fitpod_booking_v4;
GRANT INSERT,SELECT(booking_id,valid_from,valid_until,status,created_at,passcode_ciphertext,passcode_iv,passcode_auth_tag),
 UPDATE(status) ON booking_passcodes TO fitpod_booking_v4;
GRANT INSERT(booking_id,customer_id,payment_type,amount,payment_gateway,merchant_order_id,status,paid_at,request_key),
 UPDATE(gateway_transaction_id,status,paid_at) ON payments TO fitpod_booking_v4;
GRANT INSERT(customer_id,balance),UPDATE(balance,updated_at) ON wallets TO fitpod_booking_v4;
GRANT SELECT,INSERT ON wallet_transactions,booking_payment_refunds TO fitpod_booking_v4;
GRANT UPDATE(id) ON booking_payment_refunds TO fitpod_booking_v4;
