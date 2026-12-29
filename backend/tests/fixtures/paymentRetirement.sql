-- Synthetic local branch and activation. The test generates the 18 allowlisted
-- fingerprints from disposable rows using the deployed projection.
CREATE FUNCTION public.m026_retired_ids() RETURNS SETOF uuid
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog
 SET timezone='UTC' SET datestyle='ISO, YMD' AS $rule$
      SELECT id FROM (-- Eligibility for administrative retirement only. Never derive historical terms.
SELECT b.id, encode(sha256(convert_to(jsonb_build_array(
  to_jsonb(b),
  (SELECT jsonb_agg(to_jsonb(x) ORDER BY to_jsonb(x)) FROM public.booking_passcodes x WHERE x.booking_id=b.id),
  (SELECT jsonb_agg(
            jsonb_build_object(
            'id', x.id,
            'booking_id', x.booking_id,
            'cafe_order_id', x.cafe_order_id,
            'customer_id', x.customer_id,
            'payment_type', x.payment_type,
            'amount', x.amount,
            'payment_gateway', x.payment_gateway,
            'gateway_transaction_id', x.gateway_transaction_id,
            'merchant_order_id', x.merchant_order_id,
            'status', x.status,
            'paid_at', x.paid_at,
            'created_at', x.created_at
          )
            ORDER BY (jsonb_build_object(
            'id', x.id,
            'booking_id', x.booking_id,
            'cafe_order_id', x.cafe_order_id,
            'customer_id', x.customer_id,
            'payment_type', x.payment_type,
            'amount', x.amount,
            'payment_gateway', x.payment_gateway,
            'gateway_transaction_id', x.gateway_transaction_id,
            'merchant_order_id', x.merchant_order_id,
            'status', x.status,
            'paid_at', x.paid_at,
            'created_at', x.created_at
          ))
        ) FROM public.payments x WHERE x.booking_id=b.id),
  (SELECT jsonb_agg(to_jsonb(x) ORDER BY to_jsonb(x)) FROM public.wallet_transactions x WHERE x.reference_id=b.id),
  (SELECT jsonb_agg(to_jsonb(x) ORDER BY to_jsonb(x)) FROM public.booking_participants x WHERE x.booking_id=b.id),
  (SELECT jsonb_agg(to_jsonb(x) ORDER BY to_jsonb(x)) FROM public.group_booking_workflows x WHERE x.booking_id=b.id),
  (SELECT jsonb_agg(to_jsonb(x) ORDER BY to_jsonb(x)) FROM public.booking_price_breakdowns x WHERE x.booking_id=b.id)
)::text,'UTF8')),'hex') AS fingerprint
FROM public.bookings b
WHERE b.deleted_at IS NULL AND b.status='COMPLETED' AND b.payment_status='COMPLETED'
  AND b.configuration_revision IS NULL AND b.configuration_decided_at IS NULL
  AND b.occupied_until IS NULL AND b.paid_cancellation_window_minutes_snapshot IS NULL
  AND b.end_time <= now()
  AND EXISTS (SELECT FROM public.booking_passcodes p WHERE p.booking_id=b.id
              GROUP BY p.booking_id HAVING bool_and(p.created_at IS NOT NULL AND p.valid_until IS NOT NULL AND p.valid_until<=now()))
  AND NOT EXISTS (
            SELECT FROM public.payments p
            WHERE p.booking_id=b.id
              AND p.status NOT IN ('SUCCESS','FAILED')
        )
        AND NOT EXISTS (
            SELECT FROM public.payments p
            WHERE p.booking_id=b.id
              AND (
                  p.cafe_cancelled_at IS NOT NULL
                  OR p.cafe_order_id IS NOT NULL
                  OR p.topup_request_key IS NOT NULL
                  OR p.topup_cancelled_at IS NOT NULL
              )
        )
  AND NOT EXISTS (SELECT FROM public.booking_payment_refunds r WHERE r.booking_id=b.id)
ORDER BY b.id) cohort
      WHERE current_database()='postgres' AND inet_server_addr()='127.0.0.1'::inet AND current_setting('neon.branch_id',true) IS NULL AND now() >= '2020-01-01T00:00:00Z'::timestamptz
        AND fingerprint IN (__COHORT__)
        AND EXISTS (SELECT FROM public.booking_configuration_revisions
          WHERE revision_number=1 AND event_type='BASELINE' AND activates_at='2020-01-01T00:00:00Z'::timestamptz)
    $rule$;
REVOKE ALL ON FUNCTION public.m026_retired_ids() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.m026_retired_ids() TO fitpod_booking_v4;
