import { openPayHere } from '../features/payments/payHereSdk';
import {
  createBookingCheckout, getBookingPaymentStatus, getPaymentBooking,
} from '../features/booking/bookingPaymentApi';

const POLL_INTERVAL_MS = 1500;
const POLL_MAX_TRIES = 20;

export const startBookingPayHerePayment = async (bookingId, onCheckoutReady) => {
  const order = await createBookingCheckout(bookingId);
  if (!order?.orderId) throw new Error('The booking payment could not be started.');
  onCheckoutReady?.(order);

  const checkout = await openPayHere(order, 'PayHere is not available in this app build. Use a PayHere-enabled development build.');
  if (checkout.type === 'dismissed') return { status: 'cancelled', orderId: order.orderId };
  if (checkout.type === 'error') return { status: 'failed', error: checkout.errorData, orderId: order.orderId };

  for (let attempt = 0; attempt < POLL_MAX_TRIES; attempt += 1) {
    const paymentStatus = await getBookingPaymentStatus(bookingId, order.orderId);

    if (paymentStatus === 'SUCCESS') {
      return {
        status: 'success',
        orderId: order.orderId,
        booking: await getPaymentBooking(bookingId),
      };
    }
    if (paymentStatus === 'FAILED') return { status: 'failed', orderId: order.orderId };

    await new Promise((resolve) => setTimeout(resolve, POLL_INTERVAL_MS));
  }

  return { status: 'pending', orderId: order.orderId };
};
