-- Eligibility for administrative retirement only. Never derive historical terms.
SELECT b.id, encode(sha256(convert_to(jsonb_build_array(
  to_jsonb(b),
  (SELECT jsonb_agg(to_jsonb(x) ORDER BY to_jsonb(x)) FROM public.booking_passcodes x WHERE x.booking_id=b.id),
  (SELECT jsonb_agg(to_jsonb(x) ORDER BY to_jsonb(x)) FROM public.payments x WHERE x.booking_id=b.id),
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
  AND NOT EXISTS (SELECT FROM public.payments p WHERE p.booking_id=b.id AND p.status NOT IN ('SUCCESS','FAILED'))
  AND NOT EXISTS (SELECT FROM public.booking_payment_refunds r WHERE r.booking_id=b.id)
ORDER BY b.id
