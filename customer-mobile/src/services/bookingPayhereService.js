import { openPayHere, requirePayHere } from '../features/payments/payHereSdk';
import {
  createBookingCheckout, getBookingPaymentStatus, getPaymentBooking,
} from '../features/booking/bookingPaymentApi';

const POLL_INTERVAL_MS = 1500;
const POLL_MAX_TRIES = 20;

export const startBookingPayHerePayment = async (bookingId, onCheckoutReady, onCheckingStatus) => {
  const simpleLan = process.env.EXPO_PUBLIC_FITPOD_PROFILE === 'lan';
  requirePayHere();
  const order = await createBookingCheckout(bookingId);
  if (!order?.orderId || order.bookingId !== bookingId || (order.status !== 'pending' && (order.currency !== 'LKR' || !(Number(order.amount) > 0)))) throw new Error('The booking payment could not be started.');
  onCheckoutReady?.(order);

  if (order.status === 'pending') return { status: 'pending', orderId: order.orderId };
  let checkout;
  try {
    checkout = await openPayHere(order);
  } catch {
    return { status: 'pending', orderId: order.orderId, checkout: 'error' };
  }
  if (simpleLan && checkout.type !== 'completed') {
    return { status: 'pending', orderId: order.orderId, checkout: checkout.type,
      ...(checkout.diagnostic && { diagnostic: checkout.diagnostic }) };
  }

  onCheckingStatus?.();
  // SDK dismissal and errors are not settlement evidence.
  for (let attempt = 0; attempt < POLL_MAX_TRIES; attempt += 1) {
    let paymentStatus;
    try {
      paymentStatus = await getBookingPaymentStatus(bookingId, order.orderId);
    } catch {
      return { status: 'pending', orderId: order.orderId };
    }

    if (paymentStatus === 'SUCCESS') {
      try {
        return {
          status: 'success',
          orderId: order.orderId,
          booking: await getPaymentBooking(bookingId),
        };
      } catch {
        return { status: 'pending', orderId: order.orderId };
      }
    }
    if (['FAILED', 'CANCELLED', 'EXPIRED'].includes(paymentStatus)) {
      return { status: paymentStatus.toLowerCase(), orderId: order.orderId };
    }

    await new Promise((resolve) => setTimeout(resolve, POLL_INTERVAL_MS));
  }

  return { status: 'pending', orderId: order.orderId };
};
