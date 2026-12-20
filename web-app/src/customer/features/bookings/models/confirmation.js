import { settled } from '../../group-booking/models/group.js';
import { validId } from './booking.js';

// Payment owns registration. Enable each destination only after integration.
export const destinations = Object.freeze({ payment: false, receipt: false });

export function confirmationState(booking, id, elapsed = 0, group) {
  if (!validId(id) || booking?.id !== id) return 'denied';
  if (booking.booking_type === 'SHARED') {
    if (!group || group.id !== id || group.viewer.isOrganizer !== booking.is_organizer) return 'denied';
    if (booking.status === 'CANCELLED') return 'cancelled';
    if (booking.status === 'EXPIRED') return 'expired';
    if (booking.status === 'COMPLETED') return 'ended';
    if (booking.status !== 'CONFIRMED' || booking.payment_status !== 'COMPLETED' || !settled(group)) return 'unconfirmed';
    return booking.is_organizer || booking.viewer_payment_status === 'SUCCESS' ? 'confirmed' : 'denied';
  }
  if (booking.is_organizer !== true) return 'denied';
  if (booking.booking_type !== 'SOLO') return 'unsupported';
  const { status, payment_status: payment } = booking;
  if (status === 'CANCELLED') return 'cancelled';
  if (status === 'EXPIRED') return 'expired';
  if (status === 'COMPLETED') return 'ended';
  if (status === 'CONFIRMED' && payment === 'COMPLETED') return 'confirmed';
  if (status !== 'PENDING' || payment !== 'PENDING') return 'unconfirmed';
  const left = Date.parse(booking.hold_expires_at) - Date.parse(booking.server_now) - elapsed;
  if (left <= 0) return 'expired';
  if (booking.viewer_payment_status === 'PENDING' || booking.payhere_order_id) return 'pending';
  if (!(left > 0) || booking.viewer_payment_status === 'SUCCESS') return 'unconfirmed';
  return 'unpaid';
}

// History state contains navigation hints only. The payment screen must re-read
// the authenticated booking even if all of these fields are present.
export function paymentHandoff(hold, seconds) {
  if (!validId(hold?.id) || hold.is_organizer === false || hold.booking_type !== 'SOLO'
    || hold.status !== 'PENDING' || hold.payment_status !== 'PENDING' || !(seconds > 0)
    || !(Date.parse(hold.hold_expires_at) > Date.parse(hold.server_now))) return null;
  const base = '/customer/bookings/' + hold.id;
  return {
    to: base + '/payment',
    state: {
      bookingId: hold.id, status: hold.status, paymentStatus: hold.payment_status,
      expiresAt: hold.hold_expires_at, serverNow: hold.server_now,
      startTime: hold.start_time, endTime: hold.end_time, podId: hold.pod_id,
      returnTo: base + '/success', recoverTo: base,
    },
  };
}
