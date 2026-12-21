import { openPayHere } from '../features/payments/payHereSdk';
import { paymentRequest } from '../features/payments/paymentRequest';

// src/services/paymentService.js
//
// 'demo'    -> fake payment (works in Expo Go, no money moves)
// 'payhere' -> real PayHere payment (needs a development build, see steps)
export const PAYMENT_MODE = 'payhere';

export const isDemoMode = PAYMENT_MODE === 'demo';

const POLL_INTERVAL_MS = 1500;
const POLL_MAX_TRIES = 20; // ~30 seconds

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Starts a wallet top-up payment.
 * Resolves to:
 *   { status: 'success',   orderId, newBalance? }
 *   { status: 'cancelled', orderId }          user closed the PayHere screen
 *   { status: 'pending',   orderId }          paid, but backend not confirmed yet
 * Throws an Error when the payment fails.
 */
export const startPayment = async ({ amount, bookingId }) => {
  if (PAYMENT_MODE === 'demo') {
    await wait(1200);
    return { status: 'success', orderId: `WT-${Date.now()}` };
  }

  return bookingId ? startPayHereBookingPayment({ bookingId }) : startPayHerePayment({ amount });
};

const waitUntilPaid = async (orderId) => {
  for (let i = 0; i < POLL_MAX_TRIES; i += 1) {
    const topup = await paymentRequest(`/wallet/topups/${orderId}`);

    if (topup.status === 'paid') {
      return { status: 'success', orderId, newBalance: topup.newBalance };
    }

    if (topup.status === 'failed' || topup.status === 'cancelled') {
      throw new Error('Payment was not completed.');
    }

    await wait(POLL_INTERVAL_MS);
  }

  return { status: 'pending', orderId };
};

const waitUntilBookingPaid = async (orderId) => {
  for (let i = 0; i < POLL_MAX_TRIES; i += 1) {
    const payment = await paymentRequest(`/bookings/payhere/${orderId}`);
    if (payment.status === 'paid') return { status: 'success', orderId, booking: payment.booking };
    if (payment.status === 'failed') throw new Error('Booking payment was not completed.');
    await wait(POLL_INTERVAL_MS);
  }
  return { status: 'pending', orderId };
};

const startPayHereBookingPayment = async ({ bookingId }) => {
  const order = await paymentRequest(`/bookings/${bookingId}/payhere`, { method: 'POST', data: {} });
  const outcome = await openPayHere(order);
  if (outcome.type === 'dismissed') return { status: 'cancelled', orderId: order.orderId };
  if (outcome.type === 'error') throw new Error(String(outcome.errorData || 'PayHere payment failed.'));
  return waitUntilBookingPaid(order.orderId);
};

const startPayHerePayment = async ({ amount }) => {
  // 1. Backend creates the pending order
  const order = await paymentRequest('/wallet/topups', {
    method: 'POST',
    data: { amount },
  });

  // 2. Open the PayHere payment screen
  const outcome = await openPayHere(order);

  if (outcome.type === 'dismissed') {
    return { status: 'cancelled', orderId: order.orderId };
  }

  if (outcome.type === 'error') {
    throw new Error(String(outcome.errorData || 'PayHere payment failed.'));
  }

  // 3. PayHere says "completed" -> wait for our backend to confirm (notify_url)
  return waitUntilPaid(order.orderId);
};
