-- Stable, non-personal reference rows for a fresh synthetic database.
BEGIN;

-- The public seed profiles are lookup fixtures. Their password field is a disabled marker.
INSERT INTO public.users (id, name, email, password_hash, user_type, account_status) VALUES
  ('10000000-0000-4000-8000-000000000001', 'Baseline Customer A', 'baseline-a@fitpod.test', '!disabled', 'CUSTOMER', 'ACTIVE'),
  ('10000000-0000-4000-8000-000000000002', 'Baseline Customer B', 'baseline-b@fitpod.test', '!disabled', 'CUSTOMER', 'ACTIVE'),
  ('10000000-0000-4000-8000-000000000003', 'Baseline Customer C', 'baseline-c@fitpod.test', '!disabled', 'CUSTOMER', 'ACTIVE');

INSERT INTO public.customer_profiles (id, user_id) VALUES
  ('20000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001'),
  ('20000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000002'),
  ('20000000-0000-4000-8000-000000000003', '10000000-0000-4000-8000-000000000003');

INSERT INTO public.booking_settings VALUES (1, 'Asia/Colombo', 15, 5, 15, 5);

INSERT INTO public.booking_durations (id, duration_minutes, display_label)
VALUES ('30000000-0000-4000-8000-000000000001', 60, '60 minutes');

INSERT INTO public.operating_hours (id, weekday, open_time, close_time)
SELECT ('40000000-0000-4000-8000-' || lpad(weekday::text, 12, '0'))::uuid, weekday, '06:00'::time, '23:00'::time
FROM generate_series(0, 6) AS weekdays(weekday);

INSERT INTO public.booking_pricing_rules (id, rule_name, price_per_hour, is_default, applicable_days, created_at)
VALUES ('50000000-0000-4000-8000-000000000001', 'Synthetic default rate', 1500.00, true,
  ARRAY[0, 1, 2, 3, 4, 5, 6]::smallint[], '2026-01-01 00:00:00+00');

COMMIT;
