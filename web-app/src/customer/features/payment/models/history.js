import { validId } from '../../bookings/models/booking.js';
import { HISTORY_LIMIT } from '../../wallet/models/activity.js';
import { cents } from './checkout.js';

const uuid = value => typeof value === 'string' && validId(value);
const statuses = ['success', 'pending', 'failed', 'cancelled', 'expired', 'reversed', 'chargeback'];
const order = value => typeof value === 'string' && /^W[BT]-\d{6}-[A-F0-9]{6}$/.test(value);

function bookingReference(value, id) {
  if (typeof value !== 'string' || value === id) return null;
  const group = 'GB-' + id + '-';
  if (value === 'BK-' + id || (value.startsWith(group) && uuid(value.slice(group.length)))) return value;
  return /^B[KW]-\d{6}-[A-F0-9]{6}$/.test(value) ? value : null;
}

function project(row) {
  const { id, referenceId, bookingId, type, title, status, createdAt } = row;
  const amount = cents(row.amount);
  const card = id.startsWith('card-');
  let booking = null, kind, reference = null;
  if (row.kind === 'topup' && type === 'card' && order(referenceId)) {
    kind = 'Wallet top-up';
    reference = referenceId;
  } else if (row.kind === 'refund' && type === 'credit' && uuid(bookingId) && status === 'success') {
    kind = 'Booking refund';
    booking = bookingId;
    reference = id;
  } else if ((type === 'debit' || type === 'card') && uuid(bookingId)) {
    booking = bookingId;
    kind = card ? 'Card booking' : 'Wallet booking';
    reference = bookingReference(referenceId, booking);
  } else if (!card && type === 'credit' && bookingId == null) {
    // The API also calls untitled credits "Wallet top-up". Require a merchant order.
    if (title === 'Wallet top-up' && order(referenceId)) {
      kind = 'Wallet top-up';
      reference = referenceId;
    } else if (title === 'Booking cancellation refund' && status === 'success'
      && uuid(referenceId) && amount > 0) {
      // Refunds have no payment_id. Their ledger reference is the booking UUID.
      booking = referenceId;
      kind = 'Booking refund';
    }
  }
  if (!kind) return null;
  const time = typeof createdAt === 'string' && /^\d{4}-\d\d-\d\dT.*(Z|[+-]\d\d:\d\d)$/.test(createdAt)
    && Number.isFinite(Date.parse(createdAt)) ? Date.parse(createdAt) : null;
  if (kind === 'Booking refund' && time === null) return null;
  return { kind, booking, reference, time, amount: amount > 0 ? amount : null,
    status: statuses.includes(status) ? status : null };
}

export function paymentHistory(rows) {
  if (!Array.isArray(rows)) return null;
  const seen = new Set(), result = [];
  for (const row of rows.slice(0, HISTORY_LIMIT)) {
    if (typeof row?.id !== 'string' || !row.id.trim() || seen.has(row.id)
      || !['credit', 'debit', 'card', 'attempt'].includes(row.type)) return null;
    seen.add(row.id);
    const item = project(row);
    if (item) result.push(item);
  }
  return result;
}

export function filterHistory(items, { search, status, from, to }) {
  const query = search.trim().toLowerCase();
  const start = from && new Date(from + 'T00:00:00+05:30').getTime();
  const end = to && new Date(to + 'T23:59:59.999+05:30').getTime();
  return items.filter(item => (!status || (item.status ?? 'unavailable') === status)
    && (!query || [item.booking, item.reference].some(v => v?.toLowerCase().includes(query)))
    && (!from || (item.time !== null && item.time >= start))
    && (!to || (item.time !== null && item.time <= end)));
}
