import { NativeModules } from 'react-native';
import apiClient from './api/apiClient';

const POLL_INTERVAL_MS = 1500;
const POLL_MAX_TRIES = 20;

const openPayHere = (order) => {
  const PayHere = require('@payhere/payhere-mobilesdk-reactnative').default;
  if (!NativeModules.PayhereOfficial || typeof PayHere?.startPayment !== 'function') {
    throw new Error('PayHere is not available in this app build. Use a PayHere-enabled development build.');
  }

  return new Promise((resolve) => {
    PayHere.startPayment(
      {
        sandbox: order.sandbox,
        merchant_id: order.merchantId,
        notify_url: order.notifyUrl,
        order_id: order.orderId,
        items: order.items,
        amount: order.amount,
        currency: order.currency,
        hash: order.hash,
        first_name: order.firstName,
        last_name: order.lastName,
        email: order.email,
        phone: order.phone,
        address: order.address,
        city: order.city,
        country: order.country,
      },
      (paymentId) => resolve({ status: 'completed', paymentId }),
      (error) => resolve({ status: 'failed', error }),
      () => resolve({ status: 'cancelled' })
    );
  });
};

export const startBookingPayHerePayment = async (bookingId, onCheckoutReady) => {
  const checkoutResponse = await apiClient.post(`/bookings/${encodeURIComponent(bookingId)}/payhere`);
  const order = checkoutResponse.data?.data;
  if (!order?.orderId) throw new Error('The booking payment could not be started.');
  onCheckoutReady?.(order);

  const checkout = await openPayHere(order);
  if (checkout.status !== 'completed') {
    return { ...checkout, orderId: order.orderId };
  }

  for (let attempt = 0; attempt < POLL_MAX_TRIES; attempt += 1) {
    const statusResponse = await apiClient.get(
      `/bookings/${encodeURIComponent(bookingId)}/payhere-status`,
      { params: { orderId: order.orderId } }
    );
    const paymentStatus = statusResponse.data?.data?.status;

    if (paymentStatus === 'SUCCESS') {
      const bookingResponse = await apiClient.get(`/bookings/${encodeURIComponent(bookingId)}`);
      return {
        status: 'success',
        orderId: order.orderId,
        booking: bookingResponse.data?.data,
      };
    }
    if (paymentStatus === 'FAILED') return { status: 'failed', orderId: order.orderId };

    await new Promise((resolve) => setTimeout(resolve, POLL_INTERVAL_MS));
  }

  return { status: 'pending', orderId: order.orderId };
};
