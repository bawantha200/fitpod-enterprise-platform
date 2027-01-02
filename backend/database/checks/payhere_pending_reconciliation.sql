BEGIN READ ONLY;
SELECT payment_type, count(*) AS pending_payments,
  min(created_at) AS oldest_created_at, max(created_at) AS newest_created_at,
  count(*) FILTER (WHERE paid_at IS NOT NULL) AS with_paid_timestamp,
  count(*) FILTER (WHERE cancelled_at IS NOT NULL) AS with_cancellation_timestamp,
  count(*) FILTER (WHERE gateway_transaction_id IS NOT NULL) AS with_gateway_reference
FROM public.payments
WHERE payment_gateway='PAYHERE' AND status='PENDING'
GROUP BY payment_type
ORDER BY payment_type;
COMMIT;
