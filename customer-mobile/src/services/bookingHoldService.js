import apiClient from './api/apiClient';

let activeBookingHold = null;
let expiredBookingHold = null;
let sessionGeneration = 0;

export function resetBookingHolds() {
  sessionGeneration += 1;
  activeBookingHold = null;
  expiredBookingHold = null;
}

const getServerClockOffset = (hold) => {
  const serverNow = new Date(hold?.server_now).getTime();
  const receivedAt = Number(hold?.client_received_at);
  return Number.isFinite(serverNow) && Number.isFinite(receivedAt)
    ? serverNow - receivedAt
    : 0;
};

export const getBookingHoldRemainingSeconds = (hold) => {
  const expiry = new Date(hold?.hold_expires_at).getTime();
  if (!Number.isFinite(expiry)) return 0;
  return Math.max(0, Math.ceil((expiry - (Date.now() + getServerClockOffset(hold))) / 1000));
};

export const getActiveBookingHold = () => {
  if (!activeBookingHold) return null;
  if (getBookingHoldRemainingSeconds(activeBookingHold) <= 0) {
    expiredBookingHold = activeBookingHold;
    activeBookingHold = null;
    return null;
  }
  return activeBookingHold;
};

export const setActiveBookingHold = (hold) => {
  activeBookingHold = hold || null;
  if (hold) expiredBookingHold = null;
  return activeBookingHold;
};

export const hydrateActiveBookingHold = (booking) => {
  if (!booking?.id || !booking.hold_expires_at || !booking.server_now) return null;
  const startTime = new Date(booking.start_time);
  const endTime = new Date(booking.end_time);
  const duration = (endTime.getTime() - startTime.getTime()) / 3600000;
  const totalPrice = Number(booking.total_amount);
  const bookingParams = {
    selectedPod: {
      id: booking.pod_id,
      name: booking.pod_name,
      hourlyRate: undefined,
    },
    selectedPodId: booking.pod_id,
    selectedDate: startTime.toLocaleDateString('en-GB', {
      day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'Asia/Colombo',
    }),
    selectedTime: startTime.toLocaleTimeString('en-US', {
      hour: '2-digit', minute: '2-digit', hour12: true, timeZone: 'Asia/Colombo',
    }),
    startTime: startTime.toISOString(),
    endTime: endTime.toISOString(),
    duration,
    bookingType: String(booking.booking_type || 'SOLO') === 'SHARED' ? 'Group' : 'Individual',
    totalPrice,
    hourlyRateKnown: false,
    currency: 'LKR',
  };
  return setActiveBookingHold({
    ...booking,
    bookingParams,
    payHereOrderId: booking.payhere_order_id || null,
    client_received_at: Date.now(),
  });
};

export const clearActiveBookingHold = (bookingId) => {
  if (!bookingId || activeBookingHold?.id === bookingId) activeBookingHold = null;
};

export const markBookingHoldExpired = (bookingId) => {
  if (activeBookingHold?.id === bookingId) expiredBookingHold = activeBookingHold;
  clearActiveBookingHold(bookingId);
};

export const consumeExpiredBookingHold = () => {
  const expired = expiredBookingHold;
  expiredBookingHold = null;
  return expired;
};

export const validateActiveBookingHold = async () => {
  const hold = getActiveBookingHold();
  if (!hold) return { booking: null, expired: true };
  const generation = sessionGeneration;
  const response = await apiClient.get(`/bookings/${encodeURIComponent(hold.id)}`);
  if (generation !== sessionGeneration) return { booking: null, expired: true };
  const current = response.data?.data;
  const expiry = new Date(current?.hold_expires_at).getTime();
  if (current?.status !== 'PENDING' || current?.payment_status !== 'PENDING'
    || !Number.isFinite(expiry) || getBookingHoldRemainingSeconds({ ...hold, hold_expires_at: current.hold_expires_at }) <= 0) {
    clearActiveBookingHold(hold.id);
    return { booking: current, expired: true };
  }
  const updatedHold = {
    ...hold,
    ...current,
    server_now: hold.server_now,
    client_received_at: hold.client_received_at,
    bookingParams: hold.bookingParams,
  };
  setActiveBookingHold(updatedHold);
  return { booking: updatedHold, expired: false };
};

export const createBookingHold = async (bookingParams) => {
  const generation = sessionGeneration;
  const response = await apiClient.post('/bookings', {
    bookingType: bookingParams.bookingType?.toLowerCase() === 'group' ? 'SHARED' : 'SOLO',
    startTime: bookingParams.startTime,
    podId: bookingParams.selectedPodId,
    durationId: bookingParams.durationId,
    selectionKey: bookingParams.selectionKey,
  });
  if (generation !== sessionGeneration) throw new Error('Booking session ended.');
  const booking = response.data?.data?.booking;
  if (!booking?.id || !booking?.hold_expires_at) {
    throw new Error('The booking hold could not be confirmed. Please try again.');
  }
  const totalPrice = Number(booking.total_amount);
  if (!Number.isFinite(totalPrice) || totalPrice <= 0) {
    throw new Error('Check My Bookings for the reservation and its price before retrying.');
  }
  return setActiveBookingHold({
    ...booking,
    client_received_at: Date.now(),
    bookingParams: { ...bookingParams, totalPrice },
  });
};
