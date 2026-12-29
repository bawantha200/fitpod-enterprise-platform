-- Database owner review only. Run as the table owner on the approved branch.
-- Both Google login and password-confirmed linking lock the profile FOR UPDATE.
-- PostgreSQL requires UPDATE on at least one column even for a read-only row lock.
-- This permits actual timestamp edits too. No grant on identity or profile data.
BEGIN;
SET LOCAL lock_timeout = '3s';
GRANT UPDATE (updated_at) ON TABLE public.customer_profiles TO fitpod_shared_runtime;

-- Plan only, as the runtime role. No rows are locked or returned.
-- Run this check separately as the runtime if the owner cannot SET ROLE.
-- EXPLAIN SELECT id, phone, height, weight FROM public.customer_profiles
-- WHERE user_id = '00000000-0000-0000-0000-000000000000' LIMIT 2 FOR UPDATE;
COMMIT;
-- Reversal only if this grant was absent before deployment and no longer required:
-- REVOKE UPDATE (updated_at) ON public.customer_profiles FROM fitpod_shared_runtime;
