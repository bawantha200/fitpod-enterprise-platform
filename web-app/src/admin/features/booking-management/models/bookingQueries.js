import { addDays, dateKey, formatTimestamp, isDateKey, startOfWeek, timestamp } from './bookingDates.js';
import { bookingStatuses, bookingTypes, lookup, paymentMethods, paymentStatuses, statusDisplay } from './bookingModel.js';

export const defaultFilters = {
  search: '', dateType: 'createdAt', dateRange: 'all', startDate: '', endDate: '',
  status: 'all', bookingType: 'all', paymentStatus: 'all', paymentMethod: 'all', paymentOutcome: 'all',
};
export const defaultSort = { field: 'createdAt', direction: 'desc' };
export const pageSizes = [10, 25, 50];

export function bookingDateRange(filters, now) {
  const today = dateKey(now);
  switch (filters.dateRange) {
    case 'today': return { start: today, end: today };
    case 'yesterday': {
      const yesterday = addDays(today, -1);
      return { start: yesterday, end: yesterday };
    }
    case 'week': {
      const start = startOfWeek(today);
      return { start, end: addDays(start, 6) };
    }
    case 'month': {
      const start = today.slice(0, 7) + '-01';
      const next = new Date(start);
      next.setUTCMonth(next.getUTCMonth() + 1);
      return { start, end: addDays(next.toISOString().slice(0, 10), -1) };
    }
    case 'last30': return { start: addDays(today, -29), end: today };
    case 'custom': {
      const { startDate: start, endDate: end } = filters;
      if (!isDateKey(start) || !isDateKey(end)) return { error: 'Enter a valid start and end date.' };
      if (start > end) return { error: 'End date must be on or after the start date.' };
      return { start, end };
    }
    default: return {};
  }
}

const exactFields = ['status', 'bookingType', 'paymentStatus', 'paymentMethod'];

export function filterBookings(bookings, filters, range) {
  if (range.error) return [];
  const query = filters.search.trim().toLowerCase();
  return bookings.filter((booking) => {
    if (query && ![booking.id, booking.customerName, booking.customerEmail]
      .some((value) => value?.toLowerCase().includes(query))) return false;
    if (range.start) {
      const date = dateKey(booking[filters.dateType]);
      if (!date || date < range.start || date > range.end) return false;
    }
    return (!filters.paymentOutcome || filters.paymentOutcome === 'all' || booking.paymentOutcomes?.includes(filters.paymentOutcome))
      && exactFields.every((field) => filters[field] === 'all' || booking[field] === filters[field]);
  });
}

export function sortBookings(bookings, { field, direction }) {
  const getValue = (booking) => field === 'totalAmount' ? booking[field] : timestamp(booking[field]);
  return bookings.toSorted((first, second) => {
    const left = getValue(first);
    const right = getValue(second);
    if (!Number.isFinite(left)) return Number.isFinite(right) ? 1 : 0;
    if (!Number.isFinite(right)) return -1;
    return direction === 'asc' ? left - right : right - left;
  });
}

export function paginateBookings(bookings, page, pageSize) {
  const totalPages = Math.max(1, Math.ceil(bookings.length / pageSize));
  const pageNumber = Math.min(Math.max(1, page), totalPages);
  const offset = (pageNumber - 1) * pageSize;
  const records = bookings.slice(offset, offset + pageSize);
  return {
    records, pageNumber, totalPages,
    first: records.length ? offset + 1 : 0,
    last: offset + records.length,
  };
}

export function escapeCsvCell(value) {
  const raw = String(value ?? '');
  // Quoting alone cannot prevent formulas. Neutralize leading operators and control characters.
  const safe = /^[\s\p{Cc}]*[=+\-@＝＋－＠]|^ *[\t\r\n]/u.test(raw) ? "'" + raw : raw;
  return '"' + safe.replaceAll('"', '""') + '"';
}

export function createBookingCsv(bookings) {
  const rows = [[
    'Data source', 'Booking ID', 'Customer name', 'Booked On (Asia/Colombo)',
    'Session start (Asia/Colombo)', 'Session end (Asia/Colombo)', 'Booking type',
    'Participant count', 'Total amount (LKR)', 'Booking status', 'Payment status', 'Payment method',
  ], ...bookings.map((booking) => [
    'Mock data', booking.id, booking.customerName, formatTimestamp(booking.createdAt),
    formatTimestamp(booking.sessionStart), formatTimestamp(booking.sessionEnd),
    lookup(bookingTypes, booking.bookingType), booking.participantCount, booking.totalAmount,
    statusDisplay(bookingStatuses, booking.status).label,
    statusDisplay(paymentStatuses, booking.paymentStatus).label,
    lookup(paymentMethods, booking.paymentMethod),
  ])];
  return rows.map((row) => row.map(escapeCsvCell).join(',')).join('\r\n') + '\r\n';
}
