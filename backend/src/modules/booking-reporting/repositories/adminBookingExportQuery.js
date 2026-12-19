const { bookingDatePredicates, localBookingTimestamp } = require('./adminBookingDateRange');
const { utcTimestamp, verifiedPaymentJoin, groupRosterJoin, participantCount } = require('./adminBookingEvidence');

// Count and export use the same visibility and date predicates as the reporting list.
function buildBookingExportQuery(range, maxRows) {
  const values = [];
  const bind = (value) => `$${values.push(value)}`;
  const predicates = ['b.deleted_at IS NULL', ...bookingDatePredicates(range, bind)].join(' AND ');
  const asOf = utcTimestamp('statement_timestamp()');

  if (maxRows === undefined) {
    return {
      text: `SELECT COUNT(*) AS matching_count, ${asOf} AS as_of FROM bookings b WHERE ${predicates}`,
      values,
    };
  }

  // One PostgreSQL statement snapshot covers the exact count, gate and bounded projection.
  const limit = bind(maxRows);
  const text = `
    WITH matching AS (
      SELECT b.id, b.created_at FROM bookings b WHERE ${predicates}
    ), totals AS (
      SELECT COUNT(*) AS matching_count FROM matching
    ), export_ids AS MATERIALIZED (
      SELECT m.id, m.created_at FROM matching m
      CROSS JOIN totals t
      WHERE t.matching_count BETWEEN 1 AND ${limit}::bigint
      ORDER BY m.created_at DESC, m.id DESC
      LIMIT ${limit}
    )
    SELECT t.matching_count, ${asOf} AS as_of,
      COALESCE((
        SELECT json_agg(json_build_object(
          'id', b.id,
          'customerName', u.name,
          'podName', pod.name,
          'createdAt', ${localBookingTimestamp('b.created_at')},
          'sessionStart', ${localBookingTimestamp('b.start_time')},
          'sessionEnd', ${localBookingTimestamp('b.end_time')},
          'bookingType', b.booking_type,
          'participantCount', ${participantCount},
          'totalAmount', b.total_amount::text,
          'status', b.status,
          'paymentStatus', b.payment_status,
          'paymentMethod', verified_payment.payment_method
        ) ORDER BY export_ids.created_at DESC, export_ids.id DESC)
        FROM export_ids
        JOIN bookings b ON b.id = export_ids.id
        JOIN customer_profiles profile ON profile.id = b.customer_id
        JOIN users u ON u.id = profile.user_id
        JOIN pods pod ON pod.id = b.pod_id
        ${groupRosterJoin}
        ${verifiedPaymentJoin}
      ), '[]'::json) AS records
    FROM totals t`;
  return { text, values };
}

module.exports = { buildBookingExportQuery };
