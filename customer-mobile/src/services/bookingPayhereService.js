import { openPayHere, requirePayHere } from '../features/payments/payHereSdk';
import {
  createBookingCheckout, getBookingPaymentStatus, getPaymentBooking,
} from '../features/booking/bookingPaymentApi';

const POLL_INTERVAL_MS = 1500;
const POLL_MAX_TRIES = 20;

export const startBookingPayHerePayment = async (bookingId, onCheckoutReady, onCheckingStatus) => {
  const simpleLan = process.env.EXPO_PUBLIC_FITPOD_PROFILE === 'lan';
  if (simpleLan) requirePayHere();
  const order = await createBookingCheckout(bookingId);
  if (!order?.orderId) throw new Error('The booking payment could not be started.');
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
  if (checkout.type === 'dismissed') return { status: 'cancelled', orderId: order.orderId };
  if (checkout.type === 'error') return { status: 'failed', orderId: order.orderId };

  onCheckingStatus?.();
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
    if (paymentStatus === 'FAILED') return { status: 'failed', orderId: order.orderId };

    await new Promise((resolve) => setTimeout(resolve, POLL_INTERVAL_MS));
  }

  return { status: 'pending', orderId: order.orderId };
};
