import { openPayHere, requirePayHere } from '../features/payments/payHereSdk';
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
export const startPayment = async ({ amount, bookingId, onStage }) => {
  if (PAYMENT_MODE === 'demo') {
    await wait(1200);
    return { status: 'success', orderId: `WT-${Date.now()}` };
  }

  return bookingId ? startPayHereBookingPayment({ bookingId }) : startPayHerePayment({ amount, onStage });
};

export const checkTopup = async (orderId, attempts = 1) => {
  for (let i = 0; i < attempts; i += 1) {
    let topup;
    try {
      topup = await paymentRequest(`/wallet/topups/${encodeURIComponent(orderId)}`);
    } catch {
      return { status: 'pending', orderId };
    }

    if (topup?.status === 'paid' && Number.isFinite(topup.newBalance)) {
      return { status: 'success', orderId, newBalance: topup.newBalance, ...(topup.amount && { amount: topup.amount }) };
    }

    if (topup?.status === 'failed' || topup?.status === 'cancelled') {
      return { status: 'failed', orderId };
    }
    if (i + 1 < attempts) await wait(POLL_INTERVAL_MS);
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
  if (outcome.type === 'error') throw new Error('PayHere could not complete checkout. Check your booking status.');
  return waitUntilBookingPaid(order.orderId);
};

const startPayHerePayment = async ({ amount, onStage }) => {
  const simpleLan = process.env.EXPO_PUBLIC_FITPOD_PROFILE === 'lan';
  if (simpleLan) {
    const pending = await paymentRequest('/wallet/topups/pending');
    if (pending?.orderId) return checkTopup(pending.orderId);
    requirePayHere();
  }
  let order;
  try {
    order = await paymentRequest('/wallet/topups', { method: 'POST', data: { amount } });
  } catch (error) {
    if (error.status === 503 || (error.status >= 400 && error.status < 500)) throw error;
    return { status: 'pending' };
  }
  if (!order?.orderId) return { status: 'pending' };
  if (order.status === 'pending') return checkTopup(order.orderId);
  let outcome;
  try {
    onStage?.('Opening PayHere…');
    outcome = await openPayHere(order);
  } catch {
    outcome = { type: 'error' };
  }
  onStage?.('Awaiting payment confirmation…');
  const result = await checkTopup(order.orderId, outcome.type === 'completed' ? POLL_MAX_TRIES : 1);
  if (result.status === 'pending') return { ...result, checkout: outcome.type,
    ...(outcome.diagnostic && { diagnostic: outcome.diagnostic }) };
  return result;
};
