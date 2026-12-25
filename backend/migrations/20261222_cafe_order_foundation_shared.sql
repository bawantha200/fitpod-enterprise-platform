-- The M04 runner owns the transaction, target checks and checksum registration.
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';
SELECT pg_advisory_xact_lock(46190, 0);

DO $guard$
BEGIN
  IF current_database() <> 'fitpod_db' OR current_user <> 'neondb_owner'
     OR pg_is_in_recovery()
     OR current_setting('neon.branch_id', true) IS DISTINCT FROM current_setting('fitpod.m04_branch', true)
     OR current_setting('fitpod.m04_branch', true) IS NULL
     OR (SELECT datallowconn FROM pg_database WHERE datname = current_database())
     OR (SELECT count(*) FROM public.fitpod_staff_activation WHERE singleton
         AND NOT (staff_api OR expanded_authorization OR management_reads OR expanded_writers)) <> 1
     OR to_regclass('public.fitpod_cafe_schema_history') IS NOT NULL THEN
    RAISE EXCEPTION 'M04 isolation, target or first-application check failed';
  END IF;
END $guard$;

LOCK TABLE public.cafe_orders, public.order_items IN ACCESS EXCLUSIVE MODE;

-- Preserve profile FKs, UUID/timestamp defaults, selling prices and existing costs.
ALTER TABLE public.cafe_orders
  ADD COLUMN order_number bigint,
  ADD COLUMN payment_method text CHECK (payment_method IN ('wallet', 'online')),
  ADD COLUMN pickup_at timestamptz,
  ADD COLUMN notes text,
  ALTER COLUMN guest_phone TYPE varchar(30),
  ALTER COLUMN total_cost DROP NOT NULL,
  ALTER COLUMN total_cost DROP DEFAULT,
  DROP CONSTRAINT cafe_orders_status_check,
  ADD CONSTRAINT cafe_orders_status_check CHECK
    (status IN ('PENDING','ACCEPTED','PREPARING','READY','COMPLETED','REJECTED','CANCELLED'));

-- Assign display numbers only. No payment, history or menu snapshots are inferred.
WITH numbered AS (
  SELECT id, row_number() OVER (ORDER BY created_at, id) AS n FROM public.cafe_orders
)
UPDATE public.cafe_orders AS o SET order_number = numbered.n FROM numbered WHERE o.id = numbered.id;

ALTER TABLE public.cafe_orders ALTER COLUMN order_number SET NOT NULL;
ALTER TABLE public.cafe_orders
  ALTER COLUMN order_number ADD GENERATED ALWAYS AS IDENTITY,
  ADD CONSTRAINT cafe_orders_order_number_key UNIQUE (order_number);

DO $sequence$
DECLARE next_number bigint;
BEGIN
  SELECT coalesce(max(order_number),0)+1 INTO next_number FROM public.cafe_orders;
  EXECUTE format('ALTER TABLE public.cafe_orders ALTER COLUMN order_number RESTART WITH %s', next_number);
END $sequence$;

ALTER TABLE public.order_items
  ADD COLUMN item_name text,
  ADD COLUMN category_id uuid REFERENCES public.cafe_categories(id) ON DELETE RESTRICT,
  ALTER COLUMN unit_cost DROP NOT NULL,
  ALTER COLUMN unit_cost DROP DEFAULT;

CREATE TABLE public.cafe_order_status_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL REFERENCES public.cafe_orders(id) ON DELETE RESTRICT,
  status text NOT NULL CHECK
    (status IN ('PENDING','ACCEPTED','PREPARING','READY','COMPLETED','REJECTED','CANCELLED')),
  changed_by uuid REFERENCES public.users(id) ON DELETE SET NULL,
  note text,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX cafe_order_status_history_order_time_idx
  ON public.cafe_order_status_history (order_id, created_at, id);
CREATE INDEX order_items_snapshot_category_idx ON public.order_items (category_id) WHERE category_id IS NOT NULL;

CREATE TABLE public.fitpod_cafe_schema_history (
  migration_id text PRIMARY KEY,
  sha256 text NOT NULL CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  recovery_reference text NOT NULL,
  applied_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
INSERT INTO public.fitpod_cafe_schema_history (migration_id, sha256, recovery_reference)
VALUES ('cafe_order_foundation', current_setting('fitpod.m04_sha256'), current_setting('fitpod.m04_recovery'));
