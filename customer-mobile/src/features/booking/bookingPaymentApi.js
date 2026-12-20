import apiClient from '../../services/api/apiClient';

const pathFor = id => `/bookings/${encodeURIComponent(id)}`;

// Booking status is keyed by booking AND order. Wallet top-ups use a separate contract.
export async function getBookingPaymentStatus(id, orderId) {
  const response = await apiClient.get(`${pathFor(id)}/payhere-status`, { params: { orderId } });
  return response.data?.data?.status;
}

export async function getPaymentBooking(id) {
  const response = await apiClient.get(pathFor(id));
  return response.data?.data;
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
