-- Synthetic booking integration templates. Install as the dedicated setup role.
BEGIN;

CREATE TABLE public.users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  email text NOT NULL,
  password_hash text NOT NULL,
  user_type text NOT NULL CHECK (user_type = 'CUSTOMER'),
  account_status text NOT NULL CHECK (account_status IN ('ACTIVE', 'SUSPENDED')),
  deleted_at timestamptz
);
CREATE UNIQUE INDEX users_normalized_email_key ON public.users (lower(btrim(email)));

CREATE TABLE public.customer_profiles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL UNIQUE REFERENCES public.users(id),
  phone text,
  height numeric,
  weight numeric
);

CREATE TABLE public.revoked_auth_sessions (
  token_hash char(64) PRIMARY KEY,
  expires_at timestamptz NOT NULL
);
CREATE INDEX revoked_auth_sessions_expires_at_idx ON public.revoked_auth_sessions (expires_at);

CREATE TABLE public.pods (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  status text NOT NULL,
  capacity integer NOT NULL DEFAULT 3 CHECK (capacity > 0),
  location text,
  description text,
  equipment text,
  image_url text,
  hourly_rate numeric(10,2),
  created_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz
);

CREATE TABLE public.booking_settings (
  id smallint PRIMARY KEY CHECK (id = 1),
  timezone text NOT NULL,
  availability_interval_minutes integer NOT NULL CHECK (availability_interval_minutes > 0),
  hold_duration_minutes integer NOT NULL CHECK (hold_duration_minutes > 0),
  changeover_duration_minutes integer NOT NULL CHECK (changeover_duration_minutes >= 0),
  group_booking_expiry_minutes integer NOT NULL CHECK (group_booking_expiry_minutes > 0)
);

CREATE TABLE public.booking_durations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  duration_minutes integer NOT NULL UNIQUE CHECK (duration_minutes > 0),
  display_label text NOT NULL,
  is_active boolean NOT NULL DEFAULT true,
  sort_order integer NOT NULL DEFAULT 0
);

CREATE TABLE public.operating_hours (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  weekday smallint NOT NULL CHECK (weekday BETWEEN 0 AND 6),
  open_time time NOT NULL,
  close_time time NOT NULL,
  is_active boolean NOT NULL DEFAULT true,
  CHECK (close_time > open_time),
  UNIQUE (weekday, open_time)
);

CREATE TABLE public.cleaning_windows (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  weekday smallint NOT NULL CHECK (weekday BETWEEN 0 AND 6),
  start_time time NOT NULL,
  end_time time NOT NULL,
  description text,
  is_active boolean NOT NULL DEFAULT true,
  CHECK (end_time > start_time)
);

CREATE TABLE public.booking_schedule_exceptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  exception_date date NOT NULL UNIQUE,
  is_closed boolean NOT NULL,
  open_time time,
  close_time time,
  reason text,
  CHECK (is_closed OR (open_time IS NOT NULL AND close_time IS NOT NULL AND close_time > open_time))
);

CREATE TABLE public.booking_pricing_rules (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  rule_name text NOT NULL,
  start_time time,
  end_time time,
  price_per_hour numeric(10,2) NOT NULL CHECK (price_per_hour > 0),
  is_default boolean NOT NULL DEFAULT false,
  is_active boolean NOT NULL DEFAULT true,
  applicable_days smallint[] NOT NULL CHECK (
    cardinality(applicable_days) > 0 AND applicable_days <@ ARRAY[0, 1, 2, 3, 4, 5, 6]::smallint[]
  ),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (is_default OR (start_time IS NOT NULL AND end_time IS NOT NULL AND end_time > start_time))
);

CREATE TABLE public.bookings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id uuid NOT NULL REFERENCES public.customer_profiles(id),
  pod_id uuid NOT NULL REFERENCES public.pods(id),
  booking_type text NOT NULL CHECK (booking_type IN ('SOLO', 'SHARED')),
  start_time timestamptz NOT NULL,
  end_time timestamptz NOT NULL,
  hold_expires_at timestamptz,
  total_amount numeric(10,2) NOT NULL CHECK (total_amount > 0),
  payment_status text NOT NULL DEFAULT 'PENDING' CHECK (payment_status IN ('PENDING', 'COMPLETED', 'PARTIAL', 'FAILED')),
  status text NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'CONFIRMED', 'COMPLETED', 'CANCELLED', 'EXPIRED')),
  -- The hold deadline starts at insertion. Record creation on the same clock.
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz,
  cancelled_at timestamptz,
  cancellation_reason text,
  CHECK (end_time > start_time)
);
CREATE INDEX bookings_active_pod_window_idx ON public.bookings (pod_id, start_time) WHERE deleted_at IS NULL;
CREATE INDEX bookings_customer_recent_idx ON public.bookings (customer_id, start_time DESC);

-- The sandbox adds accepted_at to its copy via 20261209.
CREATE TABLE public.booking_participants (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id uuid NOT NULL REFERENCES public.bookings(id),
  customer_id uuid NOT NULL REFERENCES public.customer_profiles(id),
  status text NOT NULL CHECK (status IN ('PENDING', 'ACCEPTED', 'DECLINED', 'EXPIRED', 'PAID')),
  split_amount numeric(10,2) NOT NULL CHECK (split_amount >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (booking_id, customer_id)
);
CREATE INDEX booking_participants_customer_idx ON public.booking_participants (customer_id);

CREATE TABLE public.booking_price_breakdowns (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id uuid NOT NULL REFERENCES public.bookings(id),
  pricing_rule_id uuid REFERENCES public.booking_pricing_rules(id),
  rule_name_snapshot text NOT NULL,
  segment_start_time timestamptz NOT NULL,
  segment_end_time timestamptz NOT NULL,
  duration_minutes integer NOT NULL CHECK (duration_minutes > 0),
  price_per_hour numeric(10,2) NOT NULL CHECK (price_per_hour > 0),
  segment_amount numeric(10,2) NOT NULL CHECK (segment_amount >= 0),
  CHECK (segment_end_time > segment_start_time)
);
CREATE INDEX booking_price_breakdowns_booking_idx ON public.booking_price_breakdowns (booking_id);

-- These historical column names identify users, rather than customer profiles.
CREATE TABLE public.customer_friend_requests (
  sender_customer_id uuid NOT NULL REFERENCES public.users(id),
  receiver_customer_id uuid NOT NULL REFERENCES public.users(id),
  status text NOT NULL,
  deleted_at timestamptz,
  PRIMARY KEY (sender_customer_id, receiver_customer_id),
  CHECK (sender_customer_id <> receiver_customer_id)
);

CREATE TABLE public.wallets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id uuid NOT NULL UNIQUE REFERENCES public.customer_profiles(id),
  balance numeric(10,2) NOT NULL DEFAULT 0 CHECK (balance >= 0),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id uuid NOT NULL REFERENCES public.customer_profiles(id),
  booking_id uuid REFERENCES public.bookings(id),
  payment_type text NOT NULL CHECK (payment_type IN ('BOOKING', 'TOPUP')),
  amount numeric(10,2) NOT NULL CHECK (amount > 0),
  payment_gateway text NOT NULL CHECK (payment_gateway IN ('PAYHERE', 'WALLET')),
  merchant_order_id text NOT NULL UNIQUE,
  status text NOT NULL CHECK (status IN ('PENDING', 'SUCCESS', 'FAILED')),
  gateway_transaction_id text,
  paid_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX payments_booking_customer_idx ON public.payments (booking_id, customer_id);

CREATE TABLE public.wallet_transactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  wallet_id uuid NOT NULL REFERENCES public.wallets(id),
  payment_id uuid REFERENCES public.payments(id),
  reference_id uuid,
  amount numeric(10,2) NOT NULL CHECK (amount > 0),
  transaction_type text NOT NULL,
  description text,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT wallet_transactions_transaction_type_check CHECK (transaction_type IN ('TOPUP', 'DEDUCTION'))
);
CREATE INDEX wallet_transactions_history_idx ON public.wallet_transactions (wallet_id, created_at DESC);
CREATE INDEX wallet_transactions_payment_idx ON public.wallet_transactions (payment_id);

CREATE TABLE public.booking_passcodes (
  booking_id uuid PRIMARY KEY REFERENCES public.bookings(id),
  passcode_hash text NOT NULL,
  passcode_ciphertext text,
  passcode_iv text,
  passcode_auth_tag text,
  status text NOT NULL CHECK (status IN ('ACTIVE', 'REVOKED')),
  valid_from timestamptz NOT NULL,
  valid_until timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (valid_until > valid_from)
);

COMMIT;
