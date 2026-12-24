-- 08.3B only. No credentials, raw passcodes, customer details or gateway identifiers.
WITH target AS (
  SELECT b.* FROM public.bookings b
  WHERE (b.deleted_at IS NULL AND b.status IN ('PENDING','COMPLETED'))
     OR EXISTS (SELECT FROM public.payments p WHERE p.booking_id=b.id
       AND p.payment_gateway='PAYHERE' AND p.status='PENDING')
)
SELECT b.id, b.booking_type, b.status, b.payment_status, b.total_amount,
  b.deleted_at IS NOT NULL AS deleted, b.created_at::text, b.start_time::text, b.end_time::text,
  b.hold_expires_at::text, b.cancelled_at::text, b.hold_expires_at<=now() AS stale,
  b.end_time<=now() AS ended, extract(epoch FROM b.end_time-b.start_time)/60 AS minutes,
  g.phase, g.protocol_version, g.round_number, g.single_deadline, g.invitation_expires_at::text,
  g.confirmation_expires_at::text, g.original_total,
  (SELECT jsonb_agg(jsonb_build_object('minutes',d.duration_minutes,'amount',d.segment_amount,
     'start',d.segment_start_time,'end',d.segment_end_time) ORDER BY d.segment_start_time)
   FROM public.booking_price_breakdowns d WHERE d.booking_id=b.id) AS prices,
  (SELECT jsonb_agg(jsonb_build_object('status',bp.status,'anchor',bp.created_at,
    'starts',bp.valid_from,'ends',bp.valid_until,'ended',bp.valid_until<=now(),
    'matches',bp.valid_until=b.end_time,'before_session',bp.created_at<=b.start_time))
   FROM public.booking_passcodes bp WHERE bp.booking_id=b.id) AS passes,
  (SELECT jsonb_agg(jsonb_build_object('status',m.status,'organizer',m.customer_id=b.customer_id,
     'share',m.split_amount,'accepted',m.accepted_at,'original',t.original_share,'reason',t.removed_reason,
     'authorized',t.authorized_at,'maximum',t.authorized_max_cents,
     'rounds',(SELECT jsonb_agg(jsonb_build_array(a.round_number,a.amount_cents,a.authorized_at))
       FROM public.group_booking_round_authorizations a WHERE a.participant_id=m.id),
     'successes',(SELECT count(*) FROM public.payments p WHERE p.booking_id=b.id
       AND p.customer_id=m.customer_id AND p.status='SUCCESS' AND p.amount=m.split_amount)))
   FROM public.booking_participants m LEFT JOIN public.group_booking_participant_terms t ON t.participant_id=m.id
   WHERE m.booking_id=b.id) AS members,
  (SELECT jsonb_agg(jsonb_build_object('id',p.id,'gateway',p.payment_gateway,'status',p.status,
     'type',p.payment_type,'amount',p.amount,'created',p.created_at,'paid',p.paid_at,
     'gateway_ref',p.gateway_transaction_id IS NOT NULL,'has_order',p.merchant_order_id IS NOT NULL,
     'owner',p.customer_id=b.customer_id,
     'same_anchor',EXISTS(SELECT FROM public.booking_passcodes bp WHERE bp.booking_id=b.id AND bp.created_at=p.paid_at),
     'refunds',(SELECT count(*) FROM public.booking_payment_refunds r WHERE r.original_payment_id=p.id),
     'ledger_count',(SELECT count(*) FROM public.wallet_transactions w WHERE w.payment_id=p.id),
     'matched_debits',(SELECT count(*) FROM public.wallet_transactions w JOIN public.wallets v ON v.id=w.wallet_id
       WHERE w.payment_id=p.id AND w.reference_id=b.id AND w.amount=p.amount
         AND w.transaction_type='DEDUCTION' AND v.customer_id=p.customer_id)) ORDER BY p.created_at)
   FROM public.payments p WHERE p.booking_id=b.id) AS payments,
  (SELECT jsonb_agg(jsonb_build_object('type',w.transaction_type,'amount',w.amount,'payment',w.payment_id,
     'id',w.id,'at',w.created_at)) FROM public.wallet_transactions w WHERE w.reference_id=b.id) AS ledger,
  (SELECT jsonb_agg(jsonb_build_object('id',r.id,'payment',r.original_payment_id,'amount',r.amount,
     'at',r.created_at,'credit',r.wallet_transaction_id,'matched',p.booking_id=b.id AND p.amount=r.amount
       AND p.status='SUCCESS' AND p.customer_id=r.customer_id AND v.customer_id=r.customer_id
       AND w.reference_id=b.id AND w.transaction_type='CREDIT' AND w.amount=r.amount
       AND r.currency='LKR' AND r.destination='FITPOD_WALLET'))
   FROM public.booking_payment_refunds r LEFT JOIN public.payments p ON p.id=r.original_payment_id
   LEFT JOIN public.wallet_transactions w ON w.id=r.wallet_transaction_id LEFT JOIN public.wallets v ON v.id=w.wallet_id
   WHERE r.booking_id=b.id) AS refunds
FROM target b LEFT JOIN public.group_booking_workflows g ON g.booking_id=b.id
ORDER BY b.id;
