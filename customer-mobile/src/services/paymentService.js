import { openPayHere } from '../features/payments/payHereSdk';
import { paymentRequest } from '../features/payments/paymentRequest';

export const PAYMENT_MODE = 'payhere';
export const isDemoMode = false;
const POLL_INTERVAL_MS = 1500;
const POLL_MAX_TRIES = 20;
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

export const checkTopup = async (orderId, attempts = 1) => {
  for (let i = 0; i < attempts; i += 1) {
    let topup;
    try {
      topup = await paymentRequest(`/wallet/topups/${encodeURIComponent(orderId)}`);
    } catch {
      return { status: 'pending', orderId };
    }

    if (topup?.orderId === orderId && topup.status === 'paid' && topup.creditConfirmed === true &&
        topup.verification === 'credited' && topup.transactionId && Number.isFinite(topup.newBalance)) {
      return { status: 'success', orderId, newBalance: topup.newBalance, ...(topup.amount && { amount: topup.amount }) };
    }

    if (['failed', 'cancelled', 'expired'].includes(topup?.status)) {
      return { status: topup.status, orderId };
    }
    if (i + 1 < attempts) await wait(POLL_INTERVAL_MS);
  }

  return { status: 'pending', orderId };
};
export const startPayment = async ({ amount, bookingId, onStage }) => bookingId
  ? startPayHereBookingPayment({ bookingId })
  : require('../features/payments/walletAttempt').walletAttempt(amount, onStage);

const waitUntilBookingPaid = async (orderId) => {
  for (let i = 0; i < POLL_MAX_TRIES; i += 1) {
    const payment = await paymentRequest(`/bookings/payhere/${orderId}`);
    if (payment.status === 'paid') return { status: 'success', orderId, booking: payment.booking };
    if (['failed', 'cancelled', 'expired'].includes(payment.status)) return { status: payment.status, orderId };
    await wait(POLL_INTERVAL_MS);
  }
  return { status: 'pending', orderId };
};

const startPayHereBookingPayment = async ({ bookingId }) => {
  const order = await paymentRequest(`/bookings/${bookingId}/payhere`, { method: 'POST', data: {} });
  const outcome = await openPayHere(order);
  if (outcome.type === 'dismissed') return { status: 'pending', orderId: order.orderId };
  if (outcome.type === 'error') throw new Error('PayHere could not complete checkout. Check your booking status.');
  return waitUntilBookingPaid(order.orderId);
};
