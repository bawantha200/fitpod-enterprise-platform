// Formatting in PostgreSQL preserves sub-millisecond precision that pg's Date parser would discard.
const utcTimestamp = (column) => `to_char(${column} AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;

const paidGroupRoster = `
  SELECT bp.customer_id
  FROM booking_participants bp
  LEFT JOIN group_booking_participant_terms terms ON terms.participant_id = bp.id
  WHERE bp.booking_id = b.id AND bp.status = 'PAID' AND terms.removed_reason IS NULL`;

// The refund preflight also ties PayHere funding to pass issuance and Wallet funding to the
// matching deduction. Reporting must survive subsequent lifecycle changes to b.updated_at.
const fundingCandidates = `
  SELECT p.id, p.customer_id, p.amount, p.payment_gateway, p.paid_at,
    CASE p.payment_gateway
      WHEN 'PAYHERE' THEN NULLIF(btrim(p.gateway_transaction_id), '') IS NOT NULL
      WHEN 'WALLET' THEN p.paid_at IS NOT NULL AND (
        SELECT COUNT(*) = 1 AND BOOL_AND(
          t.reference_id = b.id AND t.amount = p.amount AND w.customer_id = p.customer_id
        ) IS TRUE
        FROM wallet_transactions t
        JOIN wallets w ON w.id = t.wallet_id
        WHERE t.payment_id = p.id AND t.transaction_type = 'DEDUCTION'
      )
      ELSE FALSE
    END AS verified
  FROM payments p
  WHERE p.booking_id = b.id
    AND b.payment_status = 'COMPLETED'
    AND b.status IN ('CONFIRMED', 'COMPLETED', 'CANCELLED')
    AND p.payment_type = 'BOOKING' AND p.status = 'SUCCESS'
    AND (
      p.payment_gateway = 'WALLET'
      OR (p.payment_gateway = 'PAYHERE' AND EXISTS (
        SELECT 1 FROM booking_passcodes issued
        WHERE issued.booking_id = b.id AND issued.created_at = p.paid_at
      ))
    )
`;

const buildVerifiedPaymentJoin = (fundingSource, includeTotals = false) => `
  LEFT JOIN LATERAL (
    SELECT CASE
      WHEN COUNT(*) <> COUNT(DISTINCT pay.customer_id)
        OR SUM(pay.amount) <> b.total_amount
        OR NOT BOOL_OR(pay.customer_id = b.customer_id)
        OR NOT BOOL_AND(pay.verified)
        THEN NULL
      WHEN COUNT(*) = 1 AND BOOL_AND(pay.payment_gateway = 'PAYHERE') THEN 'PAYHERE'
      WHEN BOOL_AND(pay.payment_gateway = 'WALLET') AND (
        (b.booking_type = 'SOLO' AND COUNT(*) = 1)
        OR (b.booking_type = 'SHARED' AND COUNT(*) >= 2
          AND COUNT(*) = (SELECT COUNT(*) FROM (${paidGroupRoster}) roster)
          AND BOOL_AND(pay.customer_id IN (${paidGroupRoster})))
      ) THEN 'WALLET'
    END AS payment_method${includeTotals ? `,
      COUNT(*)::integer AS payment_count, SUM(pay.amount) AS total_collected, MAX(pay.paid_at) AS settled_at` : ''}
    FROM ${fundingSource} pay
  ) verified_payment ON TRUE`;

const verifiedPaymentJoin = buildVerifiedPaymentJoin(`(${fundingCandidates})`);

const includedInGroupRoster = `terms.removed_reason IS NULL
      AND (bp.status IN ('ACCEPTED', 'PAID')
        OR (bp.status = 'PENDING' AND b.status = 'PENDING'
          AND COALESCE(b.hold_expires_at > statement_timestamp(), FALSE)))`;

const groupRosterJoin = `
  LEFT JOIN LATERAL (
    SELECT COUNT(*)::integer AS participant_count,
      BOOL_OR(bp.customer_id = b.customer_id) AS includes_organizer
    FROM booking_participants bp
    LEFT JOIN group_booking_participant_terms terms ON terms.participant_id = bp.id
    WHERE b.booking_type = 'SHARED' AND bp.booking_id = b.id AND ${includedInGroupRoster}
  ) group_roster ON b.booking_type = 'SHARED'`;

const participantCount = `CASE
  WHEN b.booking_type = 'SOLO' THEN 1
  WHEN group_roster.includes_organizer
    AND (b.payment_status <> 'COMPLETED' OR group_roster.participant_count >= 2)
    THEN group_roster.participant_count
END`;

module.exports = {
  utcTimestamp, fundingCandidates, buildVerifiedPaymentJoin, verifiedPaymentJoin,
  includedInGroupRoster, groupRosterJoin, participantCount,
};
