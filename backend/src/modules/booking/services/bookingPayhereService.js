const payhere = require('../../payments/index');
const { payhereOutcome } = require('../../payments/services/paymentLifecycle');
const bookingPayhereRepository = require('../repositories/bookingPayhereRepository');

const createCheckout = async (
  { bookingId, userId, channel = 'native', phone, simpleLan, getPayhereNotifyUrl },
  { repository = bookingPayhereRepository, payhereService = payhere } = {}
) => {
  if (!bookingId || !userId) {
    throw Object.assign(new Error('Booking and customer are required.'), { statusCode: 400 });
  }

  if (!['native', 'web'].includes(channel)) throw Object.assign(new Error('Invalid checkout channel.'), { statusCode: 400 });
  const web = channel === 'web';
  if (simpleLan && web) throw Object.assign(new Error("Use mobile checkout on Simple LAN."), { statusCode: 400 });
  const config = payhereService.getConfig();
  payhere.requireCheckoutOpen(config);
  const publicBaseUrl = String(process.env.PUBLIC_BASE_URL || '').replace(/\/+$/, '');
  const notifyUrl = simpleLan ? payhere.requireSandboxCallback({
    sandbox: config.sandbox,
    notifyUrl: await getPayhereNotifyUrl?.(),
  })
    : `${publicBaseUrl}/api/bookings/payhere/notify`;
  const merchantSecret = web ? config.webMerchantSecret : config.merchantSecret;
  if (!config.merchantId || !merchantSecret || (!simpleLan && !publicBaseUrl) || (web && !/^https:\/\//i.test(publicBaseUrl))) {
    throw Object.assign(new Error('PayHere booking payments are not configured on the backend.'), { statusCode: 503 });
  }
  const order = await repository.createCheckoutOrder({
    bookingId,
    userId,
    simpleLan,
    orderId: payhereService.generateOrderId(web ? 'BW' : 'BK'),
    ...(web ? { web, phone } : {}),
  });
  if (order.status === 'pending') return order;
  const currency = 'LKR';
  const amount = payhereService.formatAmount(order.amount);

  return {
    bookingId: order.bookingId,
    orderId: order.orderId,
    merchantId: config.merchantId,
    notifyUrl,
    sandbox: config.sandbox,
    amount,
    currency,
    items: `FitPod booking ${String(order.bookingId).slice(0, 8)}`,
    firstName: order.firstName,
    lastName: order.lastName,
    email: order.email,
    phone: order.phone,
    address: 'Colombo',
    city: 'Colombo',
    country: 'Sri Lanka',
    hash: payhereService.generateCheckoutHash({
      merchantId: config.merchantId,
      merchantSecret,
      orderId: order.orderId,
      amount: order.amount,
      currency,
    }),
  };
};

const getCheckoutStatus = async (
  { bookingId, orderId, userId },
  { repository = bookingPayhereRepository } = {}
) => {
  if (!bookingId || !orderId || !userId) {
    throw Object.assign(new Error('Booking, order, and customer are required.'), { statusCode: 400 });
  }
  const result = await repository.getCheckoutStatus({ bookingId, orderId, userId });
  if (!result) throw Object.assign(new Error('Booking payment not found.'), { statusCode: 404 });
  return {
    bookingId,
    orderId: result.order_id,
    status: result.payment_status,
    bookingPaymentStatus: result.booking_payment_status,
    bookingStatus: result.booking_status,
  };
};

const { setTimeout: wait } = require('node:timers/promises');
const verification = require('../../payments/services/walletSettlement');

async function reconcileCapture(orderId, { paymentId, amount, currency } = {}, {
  repository = bookingPayhereRepository, lookup = verification.lookup,
} = {}) {
  if (typeof orderId !== 'string' || !/^[\w-]{1,255}$/.test(orderId)) return { outcome: 'unknown_order' };
  const expected = await repository.findCaptureTarget(orderId);
  if (!expected) return { outcome: 'unknown_order' };
  const total = Number(expected.amount);
  if (amount !== undefined && (!verification.amountMatches(amount, total) || currency !== 'LKR')) {
    return { outcome: 'amount_mismatch' };
  }

  let evidence;
  try { evidence = await lookup(orderId); } catch { return { outcome: 'verification_unavailable' }; }
  if (!evidence) return { outcome: 'verification_unavailable' };
  const identity = String(evidence.payment_id);
  if (evidence.order_id !== orderId || evidence.currency !== 'LKR' ||
      !verification.amountMatches(evidence.amount, total) ||
      !(typeof evidence.payment_id === 'string' || Number.isSafeInteger(evidence.payment_id)) ||
      !/^[\w-]{1,255}$/.test(identity) ||
      (evidence.merchant_id != null && String(evidence.merchant_id) !== String(payhere.getConfig().merchantId)) ||
      (amount !== undefined && paymentId !== identity) ||
      evidence.status !== 'RECEIVED') {
    return { outcome: 'verification_conflict' };
  }

  try {
    return await repository.processNotification({
      orderId, amount: evidence.amount, currency: 'LKR', statusCode: '2',
      paymentId: identity, expected,
    });
  } catch (error) {
    if (error.code === '23505') return { outcome: 'verification_conflict' };
    throw error;
  }
}

// Internal one-order recovery. Repeat the authoritative read before retrying a rolled back write.
async function recoverCapture(orderId, dependencies) {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    if (attempt) await wait(250 * 2 ** (attempt - 1));
    try {
      const result = await reconcileCapture(orderId, {}, dependencies);
      if (result.outcome !== 'verification_unavailable') return result;
    } catch (error) {
      if (!['40001', '40P01'].includes(error.code)) throw error;
    }
  }
  return { outcome: 'verification_unavailable' };
}

const processNotification = async (
  body,
  { repository = bookingPayhereRepository, payhereService = payhere, lookup } = {}
) => {
  if (!payhereService.verifyNotification(body)) {
    return { outcome: 'invalid_signature' };
  }
  return processSignedNotification({
    orderId: body.order_id,
    amount: body.payhere_amount,
    currency: body.payhere_currency,
    statusCode: body.status_code,
    paymentId: body.payment_id,
  }, { repository, lookup });
};

function processSignedNotification(notification, dependencies = {}) {
  const { repository = bookingPayhereRepository } = dependencies;
  const outcome = payhereOutcome(notification.statusCode);
  if (!outcome) return { outcome: 'invalid_outcome' };
  if (outcome === 'SUCCESS') {
    if (typeof notification.amount !== 'string' || typeof notification.paymentId !== 'string' ||
        !notification.paymentId) {
      return { outcome: 'verification_conflict' };
    }
    return reconcileCapture(notification.orderId, notification, dependencies);
  }
  return repository.processNotification(notification);
}

module.exports = { createCheckout, getCheckoutStatus, processNotification, processSignedNotification, recoverCapture };
