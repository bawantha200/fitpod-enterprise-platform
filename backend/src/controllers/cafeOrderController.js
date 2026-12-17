const service = require('../services/cafeOrderService');

const send = (handler, statusCode = 200) => async (req, res, next) => {
  res.set('Cache-Control', 'no-store');
  try {
    const data = await handler(req);
    return res.status(statusCode).json({ success: true, data });
  } catch (error) {
    return next(error);
  }
};

module.exports = {
  createCustomerOrder: send((req) => service.createCustomerOrder(req.user.id, {
    ...req.body,
    notes: req.body.notes ?? req.body.note,
  }), 201),
  listCustomerOrders: send((req) => service.listCustomerOrders(req.user.id)),
  getCustomerOrder: send((req) => service.getCustomerOrder(req.user.id, req.params.orderId)),
  listStaffOrders: send((req) => service.listStaffOrders({
    bucket: req.query.bucket || 'incoming',
    status: req.query.status,
    limit: req.query.limit === undefined ? undefined : Number(req.query.limit),
    offset: req.query.offset === undefined ? undefined : Number(req.query.offset),
  })),
  getStaffOrder: send((req) => service.getStaffOrder(req.params.orderId)),
  createWalkInOrder: send((req) => service.createWalkInOrder(req.user.id, req.body), 201),
  updateStaffStatus: send((req) => service.updateStaffStatus(req.params.orderId, req.body.status, req.user.id, req.body.note || '')),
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
