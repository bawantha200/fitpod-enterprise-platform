-- Run as fitpod_booking_setup after installing the schema and seed.
-- The database owner handles CONNECT, database CREATE and public schema access.
BEGIN;

GRANT SELECT ON public.users, public.customer_profiles, public.revoked_auth_sessions,
  public.pods, public.booking_settings, public.booking_durations, public.operating_hours,
  public.cleaning_windows, public.booking_schedule_exceptions, public.booking_pricing_rules,
  public.bookings, public.booking_participants, public.booking_price_breakdowns,
  public.customer_friend_requests, public.wallets, public.payments, public.wallet_transactions,
  public.booking_passcodes TO fitpod_booking_runner;

GRANT REFERENCES (id) ON public.customer_profiles TO fitpod_booking_runner;
GRANT INSERT, DELETE ON public.pods, public.bookings, public.booking_price_breakdowns TO fitpod_booking_runner;
-- UPDATE privilege is required for locking the pod row with SELECT FOR UPDATE.
GRANT UPDATE (id) ON public.pods TO fitpod_booking_runner;
GRANT UPDATE (status, updated_at) ON public.bookings TO fitpod_booking_runner;
GRANT UPDATE (status) ON public.booking_participants TO fitpod_booking_runner;

COMMIT;
