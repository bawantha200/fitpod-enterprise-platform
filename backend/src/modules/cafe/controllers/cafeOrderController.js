const service = require('../services/cafeOrderService');

const paymentFailures = new Set([
  'PHONE_REQUIRED', 'CONTACT_REQUIRED', 'PAYMENT_CONFIG', 'PICKUP_EXPIRED',
  'STOCK_UNAVAILABLE', 'PROMOTION_UNAVAILABLE', 'PAYMENT_CHANGED', 'CHECKOUT_INVALID',
]);

const send = (handler, statusCode = 200, payment = false) => async (req, res, next) => {
  res.set('Cache-Control', 'no-store');
  try {
    const data = await handler(req);
    return res.status(statusCode).json({ success: true, data });
  } catch (error) {
    if (payment && error.code === 'PAYHERE_CHECKOUT_PAUSED' && error.statusCode === 503) {
      return res.status(503).json({
        success: false, data: { code: error.code }, message: error.message,
      });
    }
    if (payment) {
      const code = paymentFailures.has(error.cafeCode) ? error.cafeCode : null;
      if (process.env.NODE_ENV !== 'production' &&
          (process.env.NODE_ENV === 'development' || process.argv.includes('--local-development'))) {
        console.warn('Cafe payment rejected', {
          code: code || 'PAYMENT_UNAVAILABLE',
          status: Number.isInteger(error.statusCode) ? error.statusCode : 503,
          sqlState: /^[0-9A-Z]{5}$/.test(error.code) && error.severity ? error.code : undefined,
        });
      }
      if (code) {
        return res.status(error.statusCode).json({
          success: false, data: {code},
          message: error.statusCode === 503 ? 'Payment setup is unavailable.' : 'Review the checkout details.',
        });
      }
    }
    if (Number.isInteger(error.statusCode) && error.statusCode >= 400 && error.statusCode < 500) return next(error);
    return next(Object.assign(new Error('Café service temporarily unavailable. Check your order before retrying.'), { statusCode: 503 }));
  }
};

const payments = require('../repositories/cafePaymentRepository');
const { transaction } = require('../repositories/cafeOrderRepository');

function staffOrder(req, order) {
  const permissions = req.user.permissions ?? [];
  if (permissions.includes('operations.cafe_reports.read') || permissions.includes('cafe.orders.create_walk_in')) return order;
  const { id, orderNumber, source, customerName, pickupAt, notes, status, rejectionReason, createdAt, updatedAt } = order;
  return {
    id, orderNumber, source, customerName, pickupAt, notes, status, rejectionReason, createdAt, updatedAt,
    financialDetails: false,
    items: order.items.map(({ menuItemId, name, quantity }) => ({ menuItemId, name, quantity })),
    statusHistory: order.statusHistory.map(({ status, at, note }) => ({ status, at, note })),
  };
}

module.exports = {
  cancel: send(async req => {
    const { orderId } = req.params;
    const body = req.body || {};
    const verified = body.paymentMethod === 'online' && body.paymentStatus === 'PAID'
      ? await require('../services/cafeCardRefund').preflight(orderId, req.user.id) : null;
    await transaction(client => payments.cancelCustomerOrder(client, req.user.id, orderId, body, verified));
    return service.getCustomerOrder(req.user.id, orderId);
  }),
  pay: send(req => transaction(client => payments.initiate(client, req.user.id, req.params.orderId, req.body || {})), 200, true),
  notify: send(async req => {
    await transaction(client => payments.notify(client, req.body || {}));
    return null;
  }),
  createCustomerOrder: send((req) => service.createCustomerOrder(req.user.id, {
    ...req.body,
    notes: req.body.notes ?? req.body.note,
  }), 201),
  listCustomerOrders: send((req) => service.listCustomerOrders(req.user.id)),
  getCustomerOrder: send((req) => service.getCustomerOrder(req.user.id, req.params.orderId)),
  listStaffOrders: send(async (req) => (await service.listStaffOrders({
    bucket: req.query.bucket || 'incoming',
    status: req.query.status,
    limit: req.query.limit === undefined ? undefined : Number(req.query.limit),
    offset: req.query.offset === undefined ? undefined : Number(req.query.offset),
  })).map(order => staffOrder(req, order))),
  getStaffOrder: send(async (req) => staffOrder(req, await service.getStaffOrder(req.params.orderId))),
  createWalkInOrder: send((req) => service.createWalkInOrder(req.user.id, req.body), 201),
  updateStaffStatus: send(async (req) => staffOrder(req,
    await service.updateStaffStatus(req.params.orderId, req.body.status, req.user.id, req.body.note || ''))),
  listAdminOrders: send((req) => service.listAdminOrders({
    status: req.query.status,
    orderType: req.query.orderType,
    from: req.query.from,
    to: req.query.to,
    limit: req.query.limit === undefined ? undefined : Number(req.query.limit),
    offset: req.query.offset === undefined ? undefined : Number(req.query.offset),
  })),
  getAdminOrder: send((req) => service.getAdminOrder(req.params.orderId)),
};
