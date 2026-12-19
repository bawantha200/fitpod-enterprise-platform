import {
  clearActiveBookingHold,
  getActiveBookingHold,
  hydrateActiveBookingHold,
  markBookingHoldExpired,
} from '../../services/bookingHoldService';

// Reconcile the server snapshot before Home enables the booking flow.
export function reconcileHomeBookings(bookings, now = new Date()) {
  const pendingHold = bookings.find((item) => (
    item.status === 'PENDING'
    && item.payment_status === 'PENDING'
    && item.hold_expires_at
    && new Date(item.hold_expires_at) > new Date(item.server_now)
  ));
  if (pendingHold) {
    hydrateActiveBookingHold(pendingHold);
  } else {
    const localHold = getActiveBookingHold();
    if (localHold) {
      const backendHold = bookings.find((item) => item.id === localHold.id);
      if (!backendHold || backendHold.status !== 'PENDING' || backendHold.payment_status !== 'PENDING') {
        clearActiveBookingHold(localHold.id);
      } else if (new Date(backendHold.hold_expires_at) <= new Date(backendHold.server_now)) {
        markBookingHoldExpired(localHold.id);
      }
    }
  }

  const upcomingBookings = bookings
    .filter((booking) => {
      return (
        booking.status === 'CONFIRMED' &&
        booking.payment_status === 'COMPLETED' &&
        new Date(booking.start_time) > now
      );
    })
    .sort(
      (a, b) =>
        new Date(a.start_time) - new Date(b.start_time)
    );

  return upcomingBookings[0] || null;
}
