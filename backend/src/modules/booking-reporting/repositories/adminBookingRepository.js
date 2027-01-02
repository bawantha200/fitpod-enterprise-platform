const { utcTimestamp, verifiedPaymentJoin, groupRosterJoin, participantCount } = require('./adminBookingEvidence');
const { bookingDetailsQuery } = require('./adminBookingDetailsQuery');
const { bookingCalendarQuery } = require('./adminBookingCalendarQuery');
const { bookingDatePredicates } = require('./adminBookingDateRange');
const { buildBookingExportQuery } = require('./adminBookingExportQuery');
const { gymDashboardQuery, gymDashboardRecentQuery } = require('./gymDashboardQuery');

const SORT_COLUMNS = Object.freeze({
  createdAt: 'created_at',
  sessionStart: 'start_time',
  totalAmount: 'total_amount',
});

function buildReservationsQuery({
  podId, q, dateType, from, to, status, bookingType, paymentStatus, paymentMethod, paymentOutcome,
  sort, direction, page, pageSize,
}) {
  const values = [];
  const bind = (value) => `$${values.push(value)}`;
  const filters = ['b.deleted_at IS NULL'];
  const sortColumn = Object.hasOwn(SORT_COLUMNS, sort) ? SORT_COLUMNS[sort] : SORT_COLUMNS.createdAt;
  const order = direction === 'asc' ? 'ASC' : 'DESC';

  if (podId) filters.push(`b.pod_id = ${bind(podId)}::uuid`);
  if (q) {
    const term = `lower(${bind(q)}::text)`;
    filters.push(`(strpos(b.id::text, ${term}) > 0 OR strpos(lower(u.name), ${term}) > 0
      OR strpos(lower(u.email), ${term}) > 0)`);
  }
  filters.push(...bookingDatePredicates({ dateType, from, to }, bind));
  if (status) filters.push(`b.status = ${bind(status)}`);
  if (bookingType) filters.push(`b.booking_type = ${bind(bookingType)}`);
  if (paymentStatus) filters.push(`b.payment_status = ${bind(paymentStatus)}`);
  if (paymentOutcome) filters.push(`EXISTS (SELECT FROM payments attempt WHERE attempt.booking_id=b.id
    AND attempt.payment_type='BOOKING' AND attempt.status=${bind(paymentOutcome)})`);
  if (paymentMethod) filters.push(`verified_payment.payment_method = ${bind(paymentMethod)}`);

  const text = `
    WITH filtered AS (
      SELECT b.id, b.${sortColumn} AS sort_value${paymentMethod ? ', verified_payment.payment_method' : ''}
      FROM bookings b
      ${q ? 'JOIN customer_profiles profile ON profile.id = b.customer_id JOIN users u ON u.id = profile.user_id' : ''}
      ${paymentMethod ? verifiedPaymentJoin : ''}
      WHERE ${filters.join(' AND ')}
    ), page AS (
      SELECT id, sort_value${paymentMethod ? ', payment_method' : ''} FROM filtered
      ORDER BY sort_value ${order}, id ${order}
      LIMIT ${bind(pageSize)} OFFSET ${bind((page - 1) * pageSize)}
    )
    SELECT (SELECT COUNT(*) FROM filtered) AS filtered_total,
      COALESCE((
        SELECT json_agg(json_build_object(
          'id', b.id,
          'customerName', u.name,
          'customerEmail', u.email,
          'podId', b.pod_id,
          'podName', pod.name,
          'createdAt', ${utcTimestamp('b.created_at')},
          'sessionStart', ${utcTimestamp('b.start_time')},
          'sessionEnd', ${utcTimestamp('b.end_time')},
          'bookingType', b.booking_type,
          'participantCount', ${participantCount},
          'totalAmount', b.total_amount::text,
          'status', b.status,
          'paymentStatus', b.payment_status,
          'paymentOutcomes', COALESCE((SELECT array_agg(DISTINCT attempt.status::text ORDER BY attempt.status::text)
            FROM payments attempt WHERE attempt.booking_id=b.id AND attempt.payment_type='BOOKING'), ARRAY[]::text[]),
          'paymentMethod', ${paymentMethod ? 'page.payment_method' : 'verified_payment.payment_method'}
        ) ORDER BY page.sort_value ${order}, page.id ${order})
        FROM page
        JOIN bookings b ON b.id = page.id
        JOIN customer_profiles profile ON profile.id = b.customer_id
        JOIN users u ON u.id = profile.user_id
        JOIN pods pod ON pod.id = b.pod_id
        ${groupRosterJoin}
        ${paymentMethod ? '' : verifiedPaymentJoin}
      ), '[]'::json) AS items`;
  return { text, values };
}

function createAdminBookingRepository(executor, calendarExecutor) {
  const injected = executor;
  executor ??= require('../../../shared/db/db');
  calendarExecutor ??= injected ?? require('../../../shared/db/bookingPools').getBookingPool();
  return {
    async getGymDashboard({ from, to }) {
      const { rows } = await executor.query(gymDashboardQuery, [from, to]);
      return rows[0].dashboard;
    },
    async listGymDashboardRecent(filters) {
      const { rows } = await executor.query(gymDashboardRecentQuery(filters));
      return rows;
    },
    async getSummary({ podId }) {
      // statement_timestamp() is fixed for the entire statement, including empty aggregates.
      const { rows: [summary] } = await executor.query(
        `SELECT COUNT(*) AS total_bookings,
           COUNT(*) FILTER (WHERE status = 'CONFIRMED' AND payment_status = 'COMPLETED'
             AND start_time > statement_timestamp()) AS upcoming_bookings,
           COUNT(*) FILTER (WHERE status = 'COMPLETED') AS completed_bookings,
           COUNT(*) FILTER (WHERE status = 'PENDING') AS pending_bookings,
           COUNT(*) FILTER (WHERE status = 'CANCELLED') AS cancelled_bookings,
           COUNT(*) FILTER (WHERE status = 'EXPIRED') AS expired_bookings,
           ${utcTimestamp('statement_timestamp()')} AS as_of
         FROM bookings
         WHERE deleted_at IS NULL${podId ? ' AND pod_id = $1::uuid' : ''}`,
        podId ? [podId] : [],
      );
      return summary;
    },
    async getDetails(bookingId) {
      const { rows } = await executor.query(bookingDetailsQuery, [bookingId]);
      return rows[0]?.details ?? null;
    },
    async getCalendarSnapshot({ podId, startDate, endDate, timezone }) {
      const pooled = typeof calendarExecutor.connect === 'function' && !calendarExecutor.connection;
      const client = pooled ? await calendarExecutor.connect() : calendarExecutor;
      try {
        if (pooled) await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ');
        const { rows } = await client.query(bookingCalendarQuery, [podId, startDate, endDate, timezone]);
        const snapshot = rows[0]?.snapshot ?? null;
        if (snapshot?.requiresReadiness || pooled) {
          const schedule = await require('../../booking/index').calendarSchedule(client, podId);
          if (schedule && snapshot) {
            for (const day of snapshot.days) day.schedule = schedule(day.date);
            const selected = snapshot.days.find(d => !d.schedule.unknown)?.schedule;
            snapshot.settings = selected?.settings || {timezone};
            snapshot.durations = selected?.durations || [];
          }
        }
        if (pooled) await client.query('COMMIT');
        return snapshot;
      } catch (error) {
        if (pooled) await client.query('ROLLBACK');
        throw error;
      } finally {
        if (pooled) client.release();
      }
    },
    async getExportPreview(range) {
      const { rows: [result] } = await executor.query(buildBookingExportQuery(range));
      return result;
    },
    async getExportRecords(range, maxRows) {
      const { rows: [result] } = await executor.query(buildBookingExportQuery(range, maxRows));
      return result;
    },
    async listReservations(filters) {
      // Count and page share one PostgreSQL statement snapshot, including an out-of-range page.
      const { rows: [result] } = await executor.query(buildReservationsQuery(filters));
      return result;
    },
  };
}

module.exports = { createAdminBookingRepository };
