import { validId, validCardRefund } from '../../bookings/models/booking.js';
import { cents } from './checkout.js';

const text = value => typeof value === 'string' && value.trim() ? value.trim() : null;
const instant = value => text(value) && /T.*(Z|[+-]\d\d:\d\d)$/.test(value)
  && Number.isFinite(Date.parse(value)) ? value : null;

function confirmedRefund(refund, amount, method) {
  if (method === 'PAYHERE' && validCardRefund(refund) && cents(refund.amount) === amount) {
    return { reference: text(refund.id), status: refund.status, amount, card: true,
      credited: instant(refund.refunded_at) };
  }
  const credited = instant(refund?.credited_at);
  if (!credited || !text(refund.id) || refund.destination !== 'FITPOD_WALLET'
    || refund.currency !== 'LKR' || cents(refund.amount) !== amount) return null;
  return { reference: text(refund.id), credited, amount };
}

// Project at the HTTP boundary. A participant's total is never the group price.
export function receiptBooking(row, id) {
  if (!validId(id) || row?.id !== id) return null;
  const group = row.booking_type === 'SHARED';
  if (!group && (row.booking_type !== 'SOLO' || row.is_organizer !== true)) return null;
  if (!['CONFIRMED', 'COMPLETED', 'CANCELLED'].includes(row.status)
    || row.payment_status !== 'COMPLETED' || row.viewer_payment_status !== 'SUCCESS') return null;
  const amount = cents(group ? row.viewer_share : row.total_amount);
  if (!(amount > 0) || !['WALLET', 'PAYHERE'].includes(row.payment_method)) return null;
  const cancelled = row.status === 'CANCELLED';
  return {
    id, group, cancelled, amount, method: row.payment_method,
    reference: text(row.transaction_id), paid: instant(row.payment_date),
    pod: text(row.pod_name), start: instant(row.start_time), end: instant(row.end_time),
    refund: cancelled ? confirmedRefund(row.paid_refund, amount, row.payment_method) : null,
  };
}

export function matchReceipt(booking, rows) {
  if (!booking || !Array.isArray(rows)) return null;
  const card = booking.method === 'PAYHERE';
  const matches = rows.filter(row => {
    if (row?.bookingId !== booking.id || row.type !== 'debit' || row.status !== 'success'
      || !text(row.id) || row.id.startsWith('card-') !== card || cents(row.amount) !== booking.amount) return false;
    // PayHere reports the gateway ID on the booking and merchant order on the
    // ledger. Its synthetic card row uses the exact payment timestamp.
    if (card) return booking.paid && Date.parse(instant(row.createdAt)) === Date.parse(booking.paid);
    if (booking.reference && text(row.referenceId) && row.referenceId !== booking.id) {
      return booking.reference === row.referenceId;
    }
    return booking.paid && Date.parse(instant(row.createdAt)) === Date.parse(booking.paid);
  });
  if (matches.length !== 1) return null;
  // The ledger falls back to the booking ID when the merchant reference is absent.
  const reference = text(matches[0].referenceId);
  return { ...booking, reference: booking.reference || (reference === booking.id ? null : reference) };
}
