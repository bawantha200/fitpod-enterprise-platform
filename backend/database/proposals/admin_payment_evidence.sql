-- Owner review only. Test on a disposable copy before any shared deployment.
-- Run as the approved schema owner with access to these relations.
BEGIN;
CREATE VIEW public.admin_payment_evidence WITH (security_barrier=true) AS
SELECT p.id AS payment_id,
  EXISTS (SELECT FROM public.payhere_payment_review r
          WHERE r.payment_id=p.id AND r.event='CHARGEBACK') AS chargeback,
  EXISTS (SELECT FROM public.payhere_payment_review r
          WHERE r.payment_id=p.id AND r.event='LATE_SUCCESS') AS late_success,
  (SELECT max(received_at) FROM public.payhere_payment_review r
   WHERE r.payment_id=p.id) AS review_received_at,
  CASE WHEN p.payment_type='CAFE_ORDER' THEN c.state END AS card_refund,
  CASE WHEN p.payment_type='CAFE_ORDER' THEN c.checked_at END AS refund_checked_at,
  CASE WHEN p.payment_type='CAFE_ORDER' AND f.payment_status='REFUNDED'
       THEN f.refunded_at END AS refunded_at,
  (p.payment_type='CAFE_ORDER' AND f.payment_status='REFUNDED') AS cafe_refunded
FROM public.payments p
LEFT JOIN public.cafe_order_finance f ON f.payment_id=p.id AND f.order_id=p.cafe_order_id
LEFT JOIN public.cafe_card_refunds c ON c.payment_id=p.id AND p.payment_gateway='PAYHERE'
WHERE p.payment_type IN ('TOPUP','BOOKING','CAFE_ORDER');
REVOKE ALL ON public.admin_payment_evidence FROM PUBLIC;
GRANT SELECT ON public.admin_payment_evidence TO fitpod_shared_runtime;
COMMIT;
