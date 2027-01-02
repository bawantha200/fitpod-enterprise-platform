const payhere = require('../../payments/index');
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

const processNotification = async (
  body,
  { repository = bookingPayhereRepository, payhereService = payhere } = {}
) => {
  if (!payhereService.verifyNotification(body)) {
    return { outcome: 'invalid_signature' };
  }
  return repository.processNotification({
    orderId: body.order_id,
    amount: body.payhere_amount,
    currency: body.payhere_currency,
    statusCode: body.status_code,
    paymentId: body.payment_id,
  });
};

module.exports = { createCheckout, getCheckoutStatus, processNotification };
