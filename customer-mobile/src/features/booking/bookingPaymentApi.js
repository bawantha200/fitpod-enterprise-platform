import apiClient from '../../services/api/apiClient';

const pathFor = id => `/bookings/${encodeURIComponent(id)}`;

// Booking status is keyed by booking AND order. Wallet top-ups use a separate contract.
export async function getBookingPaymentStatus(id, orderId) {
  const response = await apiClient.get(`${pathFor(id)}/payhere-status`, { params: { orderId } });
  const row = response.data?.data;
  if (row?.bookingId !== id || row.orderId !== orderId) throw new Error('Unverified payment');
  return row.status;
}

export async function getPaymentBooking(id) {
  const response = await apiClient.get(pathFor(id));
  const row = response.data?.data;
  if (row?.id !== id) throw new Error('Unverified booking');
  const { id: bookingId, status, payment_status, payment_method, booking_type, total_amount,
    start_time, end_time, pod_name, is_organizer, hold_expires_at, server_now } = row;
  return { id: bookingId, status, payment_status, payment_method, booking_type, total_amount,
    start_time, end_time, pod_name, is_organizer, hold_expires_at, server_now };
}

export async function payBookingFromWallet(id) {
  const response = await apiClient.post(`${pathFor(id)}/pay-wallet`);
  return response.data?.data;
}

export const cancelBookingHold = id => apiClient.post(`${pathFor(id)}/cancel`);

export async function createBookingCheckout(id) {
  const response = await apiClient.post(`${pathFor(id)}/payhere`);
  return response.data?.data;
}
