// Ported from customer-mobile/src/utils/bookingHistory.js for the same Colombo date boundaries.
export const BOOKING_TIME_ZONE = 'Asia/Colombo';

export const TYPE_OPTIONS = [['all', 'All bookings'], ['SOLO', 'Individual'], ['SHARED', 'Group']];
export const STATUS_OPTIONS = [
  ['all', 'All statuses'], ['upcoming', 'Upcoming'], ['CONFIRMED', 'Confirmed'],
  ['COMPLETED', 'Completed'], ['PENDING', 'Pending'], ['CANCELLED', 'Cancelled'], ['EXPIRED', 'Expired'],
];
export const DATE_OPTIONS = [
  ['all', 'All dates'], ['today', 'Today'], ['yesterday', 'Yesterday'], ['week', 'This week'],
  ['month', 'This month'], ['last30', 'Last 30 days'], ['custom', 'Custom date range'],
];
export const DATE_MODES = [['session', 'Session date'], ['booked', 'Booked date']];
export const DEFAULT_HISTORY_FILTERS = { type: 'all', status: 'all', mode: 'session', period: 'all', from: '', to: '' };

const dateKeyFormat = new Intl.DateTimeFormat('en-CA', {
  timeZone: BOOKING_TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit',
});
const displayDate = new Intl.DateTimeFormat('en-LK', {
  timeZone: BOOKING_TIME_ZONE, weekday: 'short', year: 'numeric', month: 'short', day: 'numeric',
});
const shortDate = new Intl.DateTimeFormat('en-LK', {
  timeZone: BOOKING_TIME_ZONE, year: 'numeric', month: 'short', day: 'numeric',
});
const displayTime = new Intl.DateTimeFormat('en-LK', {
  timeZone: BOOKING_TIME_ZONE, hour: '2-digit', minute: '2-digit', hour12: true,
});

const timestamp = (value) => value == null || value === '' ? NaN : new Date(value).getTime();

export function bookingDateKey(value) {
  const instant = timestamp(value);
  if (!Number.isFinite(instant)) return '';
  const parts = dateKeyFormat.formatToParts(instant);
  const part = (type) => parts.find((item) => item.type === type).value;
  return `${part('year')}-${part('month')}-${part('day')}`;
}

export function validDateRange(from, to) {
  const valid = (key) => /^\d{4}-\d{2}-\d{2}$/.test(key || '')
    && Number.isFinite(Date.parse(`${key}T00:00:00Z`))
    && new Date(`${key}T00:00:00Z`).toISOString().slice(0, 10) === key;
  return valid(from) && valid(to) && from <= to;
}

export function formatHistoryDate(value, weekday = false) {
  const instant = timestamp(value);
  return Number.isFinite(instant) ? (weekday ? displayDate : shortDate).format(instant) : '';
}

export function formatHistoryTime(value) {
  const instant = timestamp(value);
  return Number.isFinite(instant) ? displayTime.format(instant).toUpperCase() : '';
}

export function formatSessionRange(start, end) {
  const first = formatHistoryTime(start);
  const last = formatHistoryTime(end);
  if (!first || !last) return 'Time unavailable';
  return bookingDateKey(start) === bookingDateKey(end)
    ? `${first} – ${last}` : `${first} – ${formatHistoryDate(end)}, ${last}`;
}

export function formatCompactDuration(start, end) {
  const total = Math.round((timestamp(end) - timestamp(start)) / 60000);
  if (!Number.isFinite(total) || total <= 0) return '—';
  const hours = Math.floor(total / 60);
  const minutes = total % 60;
  return [hours ? `${hours}h` : '', minutes ? `${minutes}m` : ''].filter(Boolean).join(' ');
}

const civilDate = (key) => new Date(`${key}T00:00:00Z`);
function shiftDate(key, days) {
  const date = civilDate(key);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function filterRange(filters, now) {
  const today = bookingDateKey(now);
  switch (filters.period) {
    case 'today': return [today, today];
    case 'yesterday': {
      const yesterday = shiftDate(today, -1);
      return [yesterday, yesterday];
    }
    case 'week': {
      const monday = shiftDate(today, -((civilDate(today).getUTCDay() + 6) % 7));
      return [monday, shiftDate(monday, 6)];
    }
    case 'month': {
      const first = `${today.slice(0, 7)}-01`;
      const last = civilDate(first);
      last.setUTCMonth(last.getUTCMonth() + 1, 0);
      return [first, last.toISOString().slice(0, 10)];
    }
    case 'last30': return [shiftDate(today, -29), today];
    case 'custom': return validDateRange(filters.from, filters.to) ? [filters.from, filters.to] : ['', ''];
    default: return null;
  }
}

const paidAndConfirmed = (booking) => booking.status === 'CONFIRMED' && booking.payment_status === 'COMPLETED';
const isUpcoming = (booking, now) => paidAndConfirmed(booking) && timestamp(booking.start_time) > now;
const isCompleted = (booking, now) => booking.status === 'COMPLETED'
  || (paidAndConfirmed(booking) && timestamp(booking.end_time) <= now);

export function historyCounts(bookings, now) {
  return { total: bookings.length, upcoming: bookings.filter((booking) => isUpcoming(booking, now)).length,
    completed: bookings.filter((booking) => isCompleted(booking, now)).length,
    cancelled: bookings.filter((booking) => booking.status === 'CANCELLED').length };
}

export function filterHistory(bookings, filters, now) {
  const range = filterRange(filters, now);
  return bookings.filter((booking) => {
    if (filters.type !== 'all' && booking.booking_type !== filters.type) return false;
    if (filters.status === 'upcoming' && !isUpcoming(booking, now)) return false;
    if (filters.status === 'COMPLETED' && !isCompleted(booking, now)) return false;
    if (!['all', 'upcoming', 'COMPLETED'].includes(filters.status) && booking.status !== filters.status) return false;
    if (!range) return true;
    const key = bookingDateKey(filters.mode === 'booked' ? booking.created_at : booking.start_time);
    return Boolean(key && key >= range[0] && key <= range[1]);
  }).sort((left, right) => timestamp(right.start_time) - timestamp(left.start_time));
}
