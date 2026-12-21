BEGIN;
SET LOCAL lock_timeout = '5s';
DO $$
BEGIN
  IF current_setting('fitpod.staff_portal_fixture', true) IS DISTINCT FROM 'verified'
     OR inet_server_addr() IS DISTINCT FROM '127.0.0.1'::inet
     OR current_user <> 'fitpod_fixture' THEN
    RAISE EXCEPTION 'Refusing Staff Portal DDL outside the verified disposable fixture';
  END IF;
END $$;

CREATE TABLE public.staff_portal_sessions (
  token_digest bytea PRIMARY KEY CHECK (octet_length(token_digest) = 32),
  user_id uuid NOT NULL REFERENCES public.staff_profiles(user_id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL,
  last_activity_at timestamptz NOT NULL,
  revoked_at timestamptz,
  CHECK (last_activity_at >= created_at AND last_activity_at < created_at + interval '12 hours')
);
CREATE INDEX staff_portal_sessions_user_idx ON public.staff_portal_sessions(user_id);

CREATE FUNCTION public.revoke_staff_portal_sessions_on_account_change()
RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
BEGIN
  IF ROW(NEW.account_status, NEW.user_type, NEW.deleted_at, NEW.password_hash)
    IS DISTINCT FROM ROW(OLD.account_status, OLD.user_type, OLD.deleted_at, OLD.password_hash) THEN
    UPDATE public.staff_portal_sessions SET revoked_at = clock_timestamp()
    WHERE user_id = NEW.id AND revoked_at IS NULL;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER staff_portal_account_change AFTER UPDATE OF account_status, user_type, deleted_at, password_hash
ON public.users FOR EACH ROW EXECUTE FUNCTION public.revoke_staff_portal_sessions_on_account_change();

CREATE TABLE public.staff_menu_availability_audit (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  actor_user_id uuid NOT NULL REFERENCES public.users(id),
  item_id uuid NOT NULL REFERENCES public.cafe_items(id),
  previous_available boolean NOT NULL,
  new_available boolean NOT NULL,
  changed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CHECK (previous_available <> new_available)
);
COMMIT;
