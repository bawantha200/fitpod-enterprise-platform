const BOOKING_TIMEZONE = 'Asia/Colombo';

function bookingDatePredicates({ dateType, from, to }, bind) {
  const column = dateType === 'sessionStart' ? 'b.start_time' : 'b.created_at';
  const predicates = [];
  if (from) predicates.push(`${column} >= (${bind(from)}::date::timestamp AT TIME ZONE '${BOOKING_TIMEZONE}')`);
  if (to) predicates.push(`${column} < ((${bind(to)}::date + 1)::timestamp AT TIME ZONE '${BOOKING_TIMEZONE}')`);
  return predicates;
}

const localBookingTimestamp = (column) =>
  `to_char(${column} AT TIME ZONE '${BOOKING_TIMEZONE}', 'YYYY-MM-DD HH24:MI:SS.US')`;

module.exports = { BOOKING_TIMEZONE, bookingDatePredicates, localBookingTimestamp };
