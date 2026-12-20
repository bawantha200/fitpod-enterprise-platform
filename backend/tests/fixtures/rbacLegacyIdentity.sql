-- Disposable projection of the catalog verified in Phases 01 and 02.
-- Existing Admin session tables are installed from their original migration.
CREATE TABLE public.users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name varchar(150) NOT NULL,
  email varchar(255) UNIQUE NOT NULL,
  password_hash text NOT NULL,
  user_type varchar(20) NOT NULL CHECK (user_type IN ('CUSTOMER', 'STAFF')),
  account_status varchar(20) NOT NULL DEFAULT 'ACTIVE'
    CHECK (account_status IN ('ACTIVE', 'SUSPENDED', 'DEACTIVATED')),
  deleted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX users_account_status_idx ON public.users (account_status);
CREATE UNIQUE INDEX users_fitpod_canonical_email_unique ON public.users (lower(btrim(email)));

CREATE TABLE public.customer_profiles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid UNIQUE NOT NULL REFERENCES public.users (id) ON DELETE CASCADE,
  phone varchar(25),
  date_of_birth date CHECK (date_of_birth <= CURRENT_DATE),
  height numeric(5,2) CHECK (height > 0),
  weight numeric(5,2) CHECK (weight > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX customer_profiles_user_id_idx ON public.customer_profiles (user_id);

CREATE TABLE public.roles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name varchar(30) UNIQUE NOT NULL CHECK (name IN ('ADMIN', 'CAFE_STAFF')),
  description text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.staff_profiles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid UNIQUE NOT NULL REFERENCES public.users (id) ON DELETE CASCADE,
  role_id uuid NOT NULL REFERENCES public.roles (id),
  employee_code varchar(50) UNIQUE NOT NULL,
  phone varchar(25),
  joined_date date,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX staff_profiles_role_id_idx ON public.staff_profiles (role_id);
