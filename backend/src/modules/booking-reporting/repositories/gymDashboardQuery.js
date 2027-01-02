const { BOOKING_TIMEZONE } = require('./adminBookingDateRange');
const { utcTimestamp } = require('./adminBookingEvidence');

const bounds = `SELECT $1::date AS start_date, $2::date AS end_date,
  $2::date - $1::date + 1 AS days`;
const localMidnight = (date) => `((${date})::timestamp AT TIME ZONE '${BOOKING_TIMEZONE}')`;

const gymDashboardQuery = `
  WITH bounds AS (${bounds}),
  grouped AS (
    SELECT (b.start_time AT TIME ZONE '${BOOKING_TIMEZONE}')::date AS day,
      b.status::text AS status, COUNT(*)::integer AS count
    FROM bookings b CROSS JOIN bounds r
    WHERE b.deleted_at IS NULL
      AND b.start_time >= ${localMidnight('r.start_date - r.days')}
      AND b.start_time < ${localMidnight('r.end_date + 1')}
    GROUP BY 1, 2
  ), daily AS (
    SELECT day, SUM(count)::integer AS total,
      COALESCE(SUM(count) FILTER (WHERE status = 'COMPLETED'), 0)::integer AS completed
    FROM grouped GROUP BY day
  )
  SELECT json_build_object(
    'asOf', ${utcTimestamp('statement_timestamp()')},
    'from', to_char(r.start_date, 'YYYY-MM-DD'),
    'to', to_char(r.end_date, 'YYYY-MM-DD'),
    'previousFrom', to_char(r.start_date - r.days, 'YYYY-MM-DD'),
    'previousTo', to_char(r.start_date - 1, 'YYYY-MM-DD'),
    'series', (SELECT json_agg(json_build_object(
      'day', to_char(r.start_date + i, 'YYYY-MM-DD'),
      'previousDay', to_char(r.start_date - r.days + i, 'YYYY-MM-DD'),
      'current', COALESCE(current_day.total, 0), 'previous', COALESCE(previous_day.total, 0),
      'completed', COALESCE(current_day.completed, 0), 'previousCompleted', COALESCE(previous_day.completed, 0)
    ) ORDER BY i)
    FROM generate_series(0, r.days - 1) i
    LEFT JOIN daily current_day ON current_day.day = r.start_date + i
    LEFT JOIN daily previous_day ON previous_day.day = r.start_date - r.days + i),
    'statuses', COALESCE((SELECT json_object_agg(status, count)
      FROM (SELECT status, SUM(count)::integer AS count FROM grouped
        WHERE day >= r.start_date GROUP BY status) totals), '{}'::json)
  ) AS dashboard FROM bounds r`;

function gymDashboardRecentQuery({ from, to, status }) {
  return {
    values: status ? [from, to, status] : [from, to],
    text: `WITH recent AS (
      SELECT b.id, b.customer_id, b.pod_id, b.created_at, b.start_time, b.status
      FROM bookings b
      WHERE b.deleted_at IS NULL AND b.start_time >= ${localMidnight('$1::date')}
        AND b.start_time < ${localMidnight('$2::date + 1')}
        ${status ? 'AND b.status = $3' : ''}
      ORDER BY b.created_at DESC, b.id DESC LIMIT 6
    )
    SELECT r.id, u.name AS "customerName", p.name AS "podName", r.status,
      ${utcTimestamp('r.start_time')} AS "sessionStart"
    FROM recent r
    LEFT JOIN customer_profiles c ON c.id = r.customer_id
    LEFT JOIN users u ON u.id = c.user_id
    LEFT JOIN pods p ON p.id = r.pod_id
    ORDER BY r.created_at DESC, r.id DESC`,
  };
}

module.exports = { gymDashboardQuery, gymDashboardRecentQuery };
