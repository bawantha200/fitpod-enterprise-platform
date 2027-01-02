const bookingPayhereService = require('../services/bookingPayhereService');
const { holdPayhereNotification } = require('../../payments/services/holdPayhereNotification');
const { financialMaintenanceEnabled } = require('../../../shared/http/financialMaintenance');

const createCheckout = async (req, res, next) => {
  try {
    const data = await bookingPayhereService.createCheckout({
      bookingId: req.params.bookingId,
      userId: req.user?.id,
      simpleLan: res.locals?.simpleLan,
      getPayhereNotifyUrl: res.locals?.getPayhereNotifyUrl,
      channel: req.body?.channel, phone: req.body?.phone,
    });
    return res.status(201).json({ success: true, data });
  } catch (error) {
    return next(error);
  }
};

const getCheckoutStatus = async (req, res, next) => {
  try {
    const data = await bookingPayhereService.getCheckoutStatus({
      bookingId: req.params.bookingId,
      orderId: req.query.orderId,
      userId: req.user?.id,
    });
    return res.json({ success: true, data });
  } catch (error) {
    return next(error);
  }
};

const payhereNotify = async (req, res, next) => {
  try {
    if (financialMaintenanceEnabled()) return await holdPayhereNotification(req.body || {}, res, ['BOOKING']);
    const result = await bookingPayhereService.processNotification(req.body || {});
    if (result.outcome === 'invalid_signature') return res.status(400).send('Invalid signature');
    if (result.outcome === 'invalid_outcome') return res.status(400).send('Unknown payment outcome');
    if (result.outcome === 'unknown_order') return res.status(404).send('Unknown booking order');
    if (result.outcome === 'amount_mismatch') return res.status(400).send('Amount mismatch');
    if (result.outcome === 'verification_unavailable') return res.status(503).send('Verification unresolved');
    if (result.outcome === 'verification_conflict') return res.status(409).send('Verification unresolved');
    if (result.outcome === 'booking_unavailable') return res.status(409).send('Booking unavailable');
    return res.status(200).send('OK');
  } catch (error) {
    return next(error);
  }
};

module.exports = { createCheckout, getCheckoutStatus, payhereNotify };
