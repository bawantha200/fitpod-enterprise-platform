import { validId } from '../../bookings/models/booking.js';

export function cents(value) {
  if (!['string', 'number'].includes(typeof value)) return null;
  const match = /^(\d+)(?:\.(\d{1,2}))?$/.exec(String(value));
  if (!match) return null;
  const amount = Number(match[1] + (match[2] || '').padEnd(2, '0'));
  return Number.isSafeInteger(amount) ? amount : null;
}

export const price = amount => Number.isSafeInteger(amount)
  ? 'Rs. ' + (amount / 100).toLocaleString('en-LK', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
  : 'Unavailable';

const time = value => typeof value === 'string' && /T.*(Z|[+-]\d\d:\d\d)$/.test(value) ? Date.parse(value) : NaN;

// Project only display and eligibility evidence. Never forward the booking payload.
export function bookingEvidence(row, id, started) {
  if (!validId(id) || row?.id !== id || row.is_organizer !== true) return { state: 'denied' };
  if (row.booking_type !== 'SOLO') return { state: 'unsupported' };
  if (row.status === 'CONFIRMED' && row.payment_status === 'COMPLETED') return { state: 'paid' };
  if (row.status === 'EXPIRED') return { state: 'expired' };
  if (row.status === 'CANCELLED' || row.status === 'COMPLETED') return { state: 'closed' };
  if (row.status !== 'PENDING' || row.payment_status !== 'PENDING'
    || row.payhere_order_id || ![undefined, null, 'FAILED', 'CANCELLED', 'EXPIRED'].includes(row.viewer_payment_status)) {
    return { state: 'pending' };
  }
  const amount = cents(row.total_amount);
  const remaining = time(row.hold_expires_at) - time(row.server_now);
  if (remaining <= 0) return { state: 'expired' };
  if (!Number.isFinite(remaining) || !(amount > 0) || !(time(row.end_time) > time(row.start_time))) {
    return { state: 'unavailable' };
  }
  return {
    state: 'hold', amount, deadline: started + remaining,
    pod: typeof row.pod_name === 'string' ? row.pod_name : 'Pod name unavailable',
    start: row.start_time, end: row.end_time,
  };
}

export function listEvidence(rows, id) {
  const row = Array.isArray(rows) && rows.find(item => item?.id === id);
  if (!row || row.is_organizer !== true || row.booking_type !== 'SOLO') return null;
  return {
    amount: cents(row.total_amount),
    clear: row.status === 'PENDING' && row.payment_status === 'PENDING' && !row.payhere_order_id,
  };
}

export function combine(booking, listing, balance) {
  if (booking.state !== 'hold') return booking;
  if (!listing || listing.amount !== booking.amount) return { state: 'unavailable' };
  if (!listing.clear) return { state: 'pending' };
  return { ...booking, balance };
}

export function eligibility(snapshot, now) {
  if (snapshot.state !== 'hold') return snapshot.state;
  if (!(snapshot.deadline > now)) return 'expired';
  if (snapshot.inactive) return 'inactive';
  if (!Number.isSafeInteger(snapshot.balance)) return 'balance';
  return snapshot.balance < snapshot.amount ? 'short' : 'ready';
}

export function unchanged(review, fresh, now) {
  return eligibility(fresh, now) === 'ready' && review.amount === fresh.amount
    && review.balance === fresh.balance && review.start === fresh.start
    && review.end === fresh.end && review.pod === fresh.pod;
}
