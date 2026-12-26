-- Review only. This repair is scoped to the verified Neon test branch.
BEGIN;
SET LOCAL search_path = pg_catalog, public;
SET LOCAL lock_timeout = '2s';
SET LOCAL statement_timeout = '15s';
SET LOCAL idle_in_transaction_session_timeout = '15s';

DO $$
BEGIN
  IF current_database() <> 'fitpod_db'
     OR current_setting('neon.branch_id', true) IS DISTINCT FROM 'br-empty-thunder-aomginpm'
     OR current_setting('neon.endpoint_id', true) IS DISTINCT FROM 'ep-broad-math-aopbqy5h'
     OR pg_is_in_recovery() THEN
    RAISE EXCEPTION 'Historical repair requires the approved Neon test target';
  END IF;
END $$;

-- Freeze writes to the candidate and evidence tables until validation and commit.
LOCK TABLE public.users, public.staff_profiles, public.customer_profiles,
  public.wallets, public.payments, public.wallet_transactions,
  public.booking_payment_refunds, public.bookings, public.booking_participants,
  public.cafe_orders, public.audit_logs IN SHARE ROW EXCLUSIVE MODE;

DO $$
DECLARE
  missing_profiles integer;
  missing_existing_wallets integer;
  profiles_inserted integer;
  wallets_inserted integer;
BEGIN
  SELECT count(*) FILTER (WHERE p.id IS NULL),
         count(*) FILTER (WHERE p.id IS NOT NULL AND w.id IS NULL)
  INTO missing_profiles, missing_existing_wallets
  FROM public.users u
  LEFT JOIN public.customer_profiles p ON p.user_id = u.id
  LEFT JOIN public.wallets w ON w.customer_id = p.id
  WHERE u.user_type = 'CUSTOMER' AND u.account_status = 'ACTIVE' AND u.deleted_at IS NULL
    AND NOT EXISTS (SELECT 1 FROM public.staff_profiles s WHERE s.user_id = u.id);

  IF EXISTS (SELECT 1 FROM public.customer_profiles GROUP BY user_id HAVING count(*) > 1)
     OR EXISTS (SELECT 1 FROM public.wallets GROUP BY customer_id HAVING count(*) > 1) THEN
    RAISE EXCEPTION 'Duplicate profiles or wallets require separate review';
  END IF;

  IF missing_profiles = 0 AND missing_existing_wallets = 0 THEN
    RAISE NOTICE 'Historical repair already satisfied: 0 profiles and 0 wallets inserted';
    RETURN;
  END IF;

  IF missing_profiles <> 2 OR missing_existing_wallets <> 5 THEN
    RAISE EXCEPTION 'Historical repair candidate counts changed; review again';
  END IF;

  -- An audit record may refer to a deleted wallet without identifying its customer.
  IF EXISTS (SELECT 1 FROM public.audit_logs a
             WHERE concat_ws(' ', a.target_entity, a.action, a.details) ~* 'wallet')
     OR EXISTS (SELECT 1 FROM public.wallet_transactions t
                LEFT JOIN public.wallets w ON w.id = t.wallet_id
                LEFT JOIN public.payments p ON p.id = t.payment_id
                WHERE w.id IS NULL OR (t.payment_id IS NOT NULL AND p.id IS NULL))
     OR EXISTS (SELECT 1 FROM public.booking_payment_refunds r
                LEFT JOIN public.wallet_transactions t ON t.id = r.wallet_transaction_id
                LEFT JOIN public.payments p ON p.id = r.original_payment_id
                WHERE t.id IS NULL OR p.id IS NULL) THEN
    RAISE EXCEPTION 'Wallet audit or orphaned financial references require manual reconciliation';
  END IF;

  INSERT INTO public.customer_profiles (user_id)
  SELECT u.id FROM public.users u
  WHERE u.user_type = 'CUSTOMER' AND u.account_status = 'ACTIVE' AND u.deleted_at IS NULL
    AND NOT EXISTS (SELECT 1 FROM public.staff_profiles s WHERE s.user_id = u.id)
    AND NOT EXISTS (SELECT 1 FROM public.customer_profiles p WHERE p.user_id = u.id)
  ON CONFLICT (user_id) DO NOTHING;
  GET DIAGNOSTICS profiles_inserted = ROW_COUNT;

  INSERT INTO public.wallets (customer_id, balance)
  SELECT p.id, 0
  FROM public.customer_profiles p
  JOIN public.users u ON u.id = p.user_id
  WHERE u.user_type = 'CUSTOMER' AND u.account_status = 'ACTIVE' AND u.deleted_at IS NULL
    AND NOT EXISTS (SELECT 1 FROM public.staff_profiles s WHERE s.user_id = u.id)
    AND NOT EXISTS (SELECT 1 FROM public.wallets w WHERE w.customer_id = p.id)
    AND NOT EXISTS (SELECT 1 FROM public.payments x WHERE x.customer_id = p.id)
    AND NOT EXISTS (SELECT 1 FROM public.booking_payment_refunds x WHERE x.customer_id = p.id)
    AND NOT EXISTS (SELECT 1 FROM public.bookings x WHERE x.customer_id = p.id)
    AND NOT EXISTS (SELECT 1 FROM public.booking_participants x WHERE x.customer_id = p.id)
    AND NOT EXISTS (SELECT 1 FROM public.cafe_orders x WHERE x.customer_id = p.id)
    AND NOT EXISTS (SELECT 1 FROM public.wallet_transactions t WHERE t.reference_id IN (p.id, u.id))
  ON CONFLICT (customer_id) DO NOTHING;
  GET DIAGNOSTICS wallets_inserted = ROW_COUNT;

  IF profiles_inserted <> missing_profiles
     OR wallets_inserted <> missing_profiles + missing_existing_wallets
     OR EXISTS (
       SELECT 1 FROM public.users u
       LEFT JOIN public.customer_profiles p ON p.user_id = u.id
       LEFT JOIN public.wallets w ON w.customer_id = p.id
       WHERE u.user_type = 'CUSTOMER' AND u.account_status = 'ACTIVE' AND u.deleted_at IS NULL
         AND NOT EXISTS (SELECT 1 FROM public.staff_profiles s WHERE s.user_id = u.id)
         AND w.id IS NULL
     ) THEN
    RAISE EXCEPTION 'Repair did not satisfy every candidate; both inserts must roll back';
  END IF;

  RAISE NOTICE 'Historical repair inserted % profiles and % wallets', profiles_inserted, wallets_inserted;
END $$;

COMMIT;
