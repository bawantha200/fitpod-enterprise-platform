export const validId = id => /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id);

export const typeLabel = type => ({ SOLO: 'Individual', SHARED: 'Group Booking' })[type] || 'Type unavailable';
export const paymentLabel = status => ({ COMPLETED: 'Paid', SUCCESS: 'Paid', PARTIAL: 'Partially Paid' })[status]
  || label(status);
export const label = value => value ? value[0].toUpperCase() + value.slice(1).toLowerCase().replaceAll('_', ' ') : 'Unavailable';
export const money = amount => amount != null && String(amount).trim() && Number.isFinite(Number(amount))
  ? 'LKR ' + Number(amount).toLocaleString('en-LK', { maximumFractionDigits: 2 }) : '—';

export function accessStatus(b, now) {
  if (b.payment_status !== 'COMPLETED' || ['CANCELLED','EXPIRED'].includes(b.status)) return 'UNAVAILABLE';
  const expiry = Date.parse(b.passcode_valid_until);
  if (!(now >= Date.parse(b.passcode_valid_from))) return 'UNAVAILABLE';
  if (expiry <= now || b.access_passcode_status === 'EXPIRED') return 'EXPIRED';
  return b.status === 'CONFIRMED' && b.access_passcode_status === 'ACTIVE'
    && b.access_passcode && expiry > now ? 'ACTIVE' : 'UNAVAILABLE';
}

export function countdown(ms) {
  const seconds = Math.ceil(ms / 1000);
  return [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60]
    .map(value => String(value).padStart(2, '0')).join(':');
}

function walletCredit(refund) {
  return refund?.destination === 'FITPOD_WALLET' && refund.currency === 'LKR'
    && Number.isFinite(Number(refund.amount)) && Number(refund.amount) > 0;
}

export const validReceipt = refund => walletCredit(refund) && Boolean(refund.id)
  && Number.isFinite(Date.parse(refund.credited_at));

export const isCardRefund = refund => refund?.destination === 'ORIGINAL_PAYMENT_METHOD'
  && refund.currency === 'LKR' && Number(refund.amount) > 0 && Number.isFinite(Number(refund.amount));

export const validCardRefund = refund => isCardRefund(refund) && Boolean(refund.id)
  && ['REFUND_REQUESTED','REFUND_PENDING','REFUND_PROCESSING','REFUND_PROCESSED','REFUND_FAILED'].includes(refund.status)
  && (refund.status !== 'REFUND_PROCESSED' || Number.isFinite(Date.parse(refund.refunded_at)));

// Use the server's clock and subtract the entire round trip, as in the native client.
export function cancellation(booking, listRow, elapsed) {
  if (booking?.is_organizer !== true || !Number.isFinite(elapsed) || elapsed < 0) return null;
  if (booking.status === 'PENDING' && booking.booking_type === 'SOLO' && booking.payment_status === 'PENDING'
    && listRow?.id === booking.id && listRow.status === 'PENDING' && listRow.payment_status === 'PENDING'
    && !listRow.payhere_order_id
    && !(booking.payment_method === 'PAYHERE' && booking.viewer_payment_status === 'PENDING')) {
    const remaining = Date.parse(booking.hold_expires_at) - Date.parse(booking.server_now) - elapsed;
    return remaining > 0 ? { remaining, paid: false } : null;
  }
  const preview = booking.paid_cancellation;
  if (booking.status !== 'CONFIRMED' || booking.payment_status !== 'COMPLETED'
    || !['SOLO', 'SHARED'].includes(booking.booking_type)
    || !((preview?.refund_processing === 'WALLET_CREDIT_ON_CONFIRM' && walletCredit(preview.expected_refund))
      || (preview?.refund_processing === 'CARD_REFUND_ON_CONFIRM' && isCardRefund(preview.expected_refund)))) return null;
  const remaining = Date.parse(preview.deadline) - Date.parse(preview.server_now) - elapsed;
  return remaining > 0 ? { remaining, paid: true, refund: preview.expected_refund } : null;
}

export function cancellationConfirmed(id, action, result) {
  if (!action.paid) return result?.cancelled === true;
  return result?.booking_id === id && result.status === 'CANCELLED' && result.payment_status === 'COMPLETED'
    && result.refund?.destination === action.refund.destination
    && ((result.refund_processing === 'CREDITED' && validReceipt(result.refund))
      || (result.refund_processing === result.refund?.status && validCardRefund(result.refund)))
    && Number(result.refund.amount) === Number(action.refund.amount);
}
