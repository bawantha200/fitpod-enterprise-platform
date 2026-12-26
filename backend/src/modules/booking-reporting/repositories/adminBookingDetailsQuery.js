const {
  utcTimestamp, fundingCandidates, buildVerifiedPaymentJoin,
  includedInGroupRoster, groupRosterJoin, participantCount,
} = require('./adminBookingEvidence');

const bookingDetailsQuery = `
  WITH booking AS MATERIALIZED (
    SELECT id, customer_id, pod_id, booking_type, status, payment_status, total_amount,
      created_at, start_time, end_time, hold_expires_at, cancelled_at, cancellation_reason,
      (to_jsonb(source)->>'occupied_until')::timestamptz AS occupied_until
    FROM bookings source
    WHERE id = $1::uuid AND deleted_at IS NULL
  ), funding AS MATERIALIZED (
    SELECT candidate.id, candidate.customer_id, candidate.amount,
      candidate.payment_gateway, candidate.paid_at, candidate.verified
    FROM booking b
    CROSS JOIN LATERAL (${fundingCandidates}) candidate
  ), settlement AS (
    SELECT b.id AS booking_id, verified_payment.payment_method,
      verified_payment.payment_count, verified_payment.total_collected, verified_payment.settled_at
    FROM booking b
    ${buildVerifiedPaymentJoin('funding', true)}
  ), refund_candidates AS MATERIALIZED (
    SELECT r.id, r.booking_id, r.original_payment_id, r.customer_id, r.amount, r.currency,
      r.destination, r.created_at, r.wallet_transaction_id,
      COUNT(*) OVER (PARTITION BY r.original_payment_id) AS payment_refund_count,
      COUNT(*) OVER (PARTITION BY r.wallet_transaction_id) AS credit_refund_count
    FROM booking_payment_refunds r
    JOIN booking b ON b.id = r.booking_id
  ), verified_refunds AS MATERIALIZED (
    SELECT r.id, r.original_payment_id, r.customer_id, round(r.amount, 2) AS amount, r.destination, r.created_at
    FROM refund_candidates r
    JOIN booking b ON b.id = r.booking_id AND b.status = 'CANCELLED'
    JOIN settlement s ON s.booking_id = b.id AND s.payment_method IS NOT NULL
    JOIN funding p ON p.id = r.original_payment_id AND p.customer_id = r.customer_id AND p.amount = r.amount
    JOIN wallet_transactions wt ON wt.id = r.wallet_transaction_id
    JOIN wallets w ON w.id = wt.wallet_id AND w.customer_id = r.customer_id
    WHERE r.payment_refund_count = 1 AND r.credit_refund_count = 1
      AND r.currency = 'LKR' AND r.destination = 'FITPOD_WALLET'
      AND wt.transaction_type = 'CREDIT' AND wt.amount = r.amount AND wt.reference_id = b.id
      AND wt.description = 'Booking cancellation refund'
  )
  SELECT json_build_object(
    'id', b.id,
    'podId', b.pod_id,
    'podName', pod.name,
    'podLocation', pod.location,
    'bookingType', b.booking_type,
    'status', b.status,
    'paymentStatus', b.payment_status,
    'createdAt', ${utcTimestamp('b.created_at')},
    'sessionStart', ${utcTimestamp('b.start_time')},
    'sessionEnd', ${utcTimestamp('b.end_time')},
    'occupiedUntil', ${utcTimestamp('b.occupied_until')},
    'cleaningBufferMinutes', EXTRACT(EPOCH FROM b.occupied_until - b.end_time) / 60,
    'durationMinutes', EXTRACT(EPOCH FROM b.end_time - b.start_time) / 60,
    'totalAmount', b.total_amount::text,
    'currency', 'LKR',
    'participantCount', ${participantCount},
    'holdExpiresAt', ${utcTimestamp('b.hold_expires_at')},
    'holdActive', b.status = 'PENDING' AND COALESCE(b.hold_expires_at > statement_timestamp(), FALSE),
    'asOf', ${utcTimestamp('statement_timestamp()')},
    'customer', json_build_object(
      'customerProfileId', b.customer_id, 'name', owner_user.name, 'email', owner_user.email,
      'role', CASE WHEN b.booking_type = 'SHARED' THEN 'ORGANIZER' ELSE 'CUSTOMER' END
    ),
    'groupWorkflow', CASE WHEN g.booking_id IS NOT NULL THEN json_build_object(
      'phase', g.phase, 'protocolVersion', g.protocol_version, 'roundNumber', g.round_number,
      'invitationExpiresAt', ${utcTimestamp('g.invitation_expires_at')},
      'confirmationExpiresAt', ${utcTimestamp('g.confirmation_expires_at')},
      'readyAt', ${utcTimestamp('g.ready_at')}
    ) END,
    'participants', COALESCE((
      SELECT json_agg(json_build_object(
        'id', bp.id,
        'customerProfileId', bp.customer_id,
        'name', participant_user.name,
        'role', CASE WHEN bp.customer_id = b.customer_id THEN 'ORGANIZER' ELSE 'MEMBER' END,
        'participationStatus', bp.status,
        'removedReason', terms.removed_reason,
        'includedInParticipantCount', ${includedInGroupRoster},
        'recordedShareAmount', bp.split_amount::text,
        'agreedAmount', CASE WHEN terms.removed_reason IS NULL AND (
          bp.status = 'PAID' OR (bp.status = 'ACCEPTED' AND round_auth.amount_cents = bp.split_amount * 100)
        ) THEN bp.split_amount::text END,
        'collectedAmount', payer.amount::text,
        'paymentStatus', CASE WHEN payer.id IS NOT NULL THEN 'COMPLETED' END,
        'paidAt', ${utcTimestamp('payer.paid_at')},
        'acceptedAt', ${utcTimestamp('bp.accepted_at')},
        'rejectedAt', NULL,
        'refundedAmount', refund.amount::text
      ) ORDER BY (bp.customer_id = b.customer_id) DESC, bp.created_at, bp.id)
      FROM booking_participants bp
      JOIN customer_profiles participant_profile ON participant_profile.id = bp.customer_id
      JOIN users participant_user ON participant_user.id = participant_profile.user_id
      LEFT JOIN group_booking_participant_terms terms ON terms.participant_id = bp.id
      LEFT JOIN group_booking_round_authorizations round_auth
        ON round_auth.participant_id = bp.id AND round_auth.round_number = g.round_number
      LEFT JOIN funding payer ON payer.customer_id = bp.customer_id AND s.payment_method IS NOT NULL
      LEFT JOIN verified_refunds refund ON refund.original_payment_id = payer.id
      WHERE b.booking_type = 'SHARED' AND bp.booking_id = b.id
    ), '[]'::json),
    'payment', json_build_object(
      'originalAmount', b.total_amount::text,
      'method', s.payment_method,
      'collectedAmount', CASE WHEN s.payment_method IS NOT NULL THEN s.total_collected::text END,
      'settledAt', CASE WHEN s.payment_method IS NOT NULL THEN ${utcTimestamp('s.settled_at')} END,
      'status', b.payment_status,
      'evidenceStatus', CASE
        WHEN s.payment_method IS NOT NULL THEN 'VERIFIED'
        WHEN payments.has_success OR b.payment_status IN ('COMPLETED', 'PARTIAL') THEN 'UNVERIFIED'
        ELSE 'NO_SUCCESS_RECORDED'
      END,
      'hasUnattributedPayHereSuccess', payments.has_unattributed_payhere_success,
      'records', COALESCE((
        SELECT json_agg(json_build_object(
          'id', p.id, 'payerCustomerProfileId', p.customer_id, 'method', p.payment_gateway,
          'amount', p.amount::text, 'paidAt', ${utcTimestamp('p.paid_at')}
        ) ORDER BY p.paid_at, p.id)
        FROM funding p WHERE s.payment_method IS NOT NULL
      ), '[]'::json)
    ),
    'cancellation', json_build_object(
      'cancelled', b.status = 'CANCELLED',
      'cancelledAt', ${utcTimestamp('b.cancelled_at')},
      'reason', b.cancellation_reason,
      'type', CASE WHEN b.status = 'CANCELLED' THEN CASE
        WHEN b.payment_status = 'COMPLETED' THEN 'PAID'
        WHEN b.payment_status IN ('PENDING', 'FAILED') AND NOT payments.has_success THEN 'UNPAID'
        ELSE 'UNKNOWN'
      END END
    ),
    'refund', json_build_object(
      'evidenceStatus', CASE
        WHEN refund.complete THEN 'VERIFIED'
        WHEN refund.verified_count > 0 THEN 'PARTIALLY_VERIFIED'
        WHEN EXISTS (SELECT 1 FROM refund_candidates)
          OR (b.status = 'CANCELLED' AND (payments.has_success OR b.payment_status IN ('COMPLETED', 'PARTIAL')))
          THEN 'UNVERIFIED'
        ELSE 'NOT_APPLICABLE'
      END,
      'processingStatus', CASE WHEN refund.complete THEN 'CREDITED' END,
      'totalRefundedAmount', refund.total_refunded,
      'destination', CASE WHEN refund.verified_count > 0 THEN 'FITPOD_WALLET' END,
      'records', refund.records
    ),
    'accessPass', json_build_object(
      'exists', pass.booking_id IS NOT NULL,
      'persistedStatus', pass.status,
      'effectiveStatus', CASE
        WHEN pass.booking_id IS NULL THEN 'NOT_ISSUED'
        WHEN pass.status = 'REVOKED' THEN 'REVOKED'
        WHEN pass.status = 'EXPIRED' OR pass.valid_until <= statement_timestamp() THEN 'EXPIRED'
        WHEN pass.status = 'ACTIVE' AND pass.valid_from > statement_timestamp() THEN 'SCHEDULED'
        WHEN pass.status = 'ACTIVE' AND pass.valid_from <= statement_timestamp()
          AND pass.valid_until > statement_timestamp() THEN 'ACTIVE'
      END,
      'validFrom', ${utcTimestamp('pass.valid_from')},
      'issuedAt', ${utcTimestamp('pass.created_at')},
      'validUntil', ${utcTimestamp('pass.valid_until')}
    )
  ) AS details
  FROM booking b
  JOIN customer_profiles owner_profile ON owner_profile.id = b.customer_id
  JOIN users owner_user ON owner_user.id = owner_profile.user_id
  JOIN pods pod ON pod.id = b.pod_id
  JOIN settlement s ON s.booking_id = b.id
  LEFT JOIN group_booking_workflows g ON g.booking_id = b.id AND b.booking_type = 'SHARED'
  LEFT JOIN booking_passcodes pass ON pass.booking_id = b.id
  ${groupRosterJoin}
  CROSS JOIN LATERAL (
    SELECT COUNT(*) > 0 AS has_success,
      COALESCE(BOOL_OR(p.payment_gateway = 'PAYHERE'
        AND (pass.created_at IS NULL OR p.paid_at IS DISTINCT FROM pass.created_at)), FALSE)
        AS has_unattributed_payhere_success
    FROM payments p
    WHERE p.booking_id = b.id AND p.payment_type = 'BOOKING' AND p.status = 'SUCCESS'
  ) payments
  CROSS JOIN LATERAL (
    SELECT COUNT(*) AS verified_count,
      COUNT(*) > 0 AND COUNT(*) = s.payment_count
        AND COUNT(*) = (SELECT COUNT(*) FROM refund_candidates) AS complete,
      SUM(r.amount)::text AS total_refunded,
      COALESCE(json_agg(json_build_object(
        'id', r.id, 'originalPaymentId', r.original_payment_id, 'payerCustomerProfileId', r.customer_id,
        'amount', r.amount::text, 'destination', r.destination, 'creditedAt', ${utcTimestamp('r.created_at')}
      ) ORDER BY r.created_at, r.id), '[]'::json) AS records
    FROM verified_refunds r
  ) refund`;

module.exports = { bookingDetailsQuery };
