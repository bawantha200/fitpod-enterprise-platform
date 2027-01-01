const bookingService = require('../services/bookingService');
const { cancelPaidBooking } = require('../services/paidBookingCancellationService');
const pool = require('../../../shared/db/db');
const bookingRepository = require('../repositories/bookingRepository');
const payhere = require('../../payments/index');
const { successResponse: respond } = require('../../../shared/http/apiResponse');
const { customerBooking } = require('../services/customerOptions');
const successResponse = (res, message, data, status) => respond(res, message, customerBooking(data), status);

const getBookingDurations = async (req, res, next) => {
  try {
    if (req.query?.includeOptions === '1') {
      const result = await bookingService.getCustomerOptions({ date: req.query.date, podId: req.query.podId });
      return res.status(200).json({ success:true, message:'Booking durations retrieved successfully.', ...result });
    }
    const durations = await bookingService.getBookingDurations({ date: req.query?.date, podId: req.query?.podId });

    return successResponse(
      res,
      'Booking durations retrieved successfully.',
      durations
    );
  } catch (error) {
    next(error);
  }
};

const getAvailability = async (req, res, next) => {
  try {
    const availability = await bookingService.getBookingAvailability({
      date: req.query.date,
      podId: req.query.podId,
      durationId: req.query.durationId,
    });

    return successResponse(
      res,
      'Booking availability retrieved successfully.',
      availability
    );
  } catch (error) {
    next(error);
  }
};

// Create a temporary booking hold
const createBooking = async (req, res, next) => {
  try {
    const userId = req.user?.id;

    if (!userId) {
      const error = new Error('Authentication required.');
      error.statusCode = 401;
      throw error;
    }

    const {
      bookingType,
      startTime,
      podId,
      durationId,
    } = req.body;

    const result = await bookingService.createBooking({
      userId,
      selectionKey: req.body.selectionKey,
      bookingType,
      startTime,
      podId,
      durationId,
    });

    return successResponse(
      res,
      'Booking hold created successfully.',
      result,
      201
    );
  } catch (error) {
    error.operation = 'CREATE_BOOKING_HOLD';
    next(error);
  }
};

// Get booking details
const getBookingById = async (req, res, next) => {
  try {
    const { bookingId } = req.params;
    const userId = req.user?.id;

    const booking =
      await bookingService.getBookingById(bookingId, userId, {
        paidCancellationRuntime: req.app?.locals.paidBookingCancellation,
      });

    return successResponse(
      res,
      'Booking details retrieved successfully.',
      booking
    );
  } catch (error) {
    next(error);
  }
};

const payWithWallet = async (req, res, next) => {
  try {
    const result = await bookingService.payWithWallet(req.params.bookingId, req.user.id);
    return successResponse(res, 'Booking paid and access pass prepared.', result);
  } catch (error) {
    next(error);
  }
};

const cancelBooking = async (req, res, next) => {
  try {
    const result = await bookingService.cancelBooking(req.params.bookingId, req.user.id);
    return successResponse(res, 'Booking cancelled successfully.', result);
  } catch (error) {
    next(error);
  }
};

const cancelPaid = async (req, res, next) => {
  try {
    const result = await cancelPaidBooking(req.params.bookingId, req.user.id, req.app.locals.paidBookingCancellation);
    return successResponse(res, 'Booking cancelled successfully.', result);
  } catch (error) {
    next(error);
  }
};
const createPayherePayment = async (req, res, next) => {
  try {
    const userId = req.user.id;
    const { bookingId } = req.params;
    const config = payhere.getConfig();
    payhere.requireCheckoutOpen(config);
    if (!config.merchantId || !config.merchantSecret || !config.notifyUrl) {
      const error = new Error('PayHere is not configured on the backend.'); error.statusCode = 503; throw error;
    }
    const userResult = await pool.query(`SELECT u.name, u.email, cp.phone FROM users u LEFT JOIN customer_profiles cp ON cp.user_id=u.id WHERE u.id=$1 AND u.deleted_at IS NULL`, [userId]);
    const user = userResult.rows[0];
    if (!user) { const error = new Error('User not found.'); error.statusCode = 404; throw error; }
    requireCanonicalPaymentEmail(user.email);
    const orderId = payhere.generateOrderId('BK');
    const payment = await bookingRepository.createPayhereBookingPayment({ bookingId, userId, orderId });
    const [firstName, ...rest] = (user.name || '').trim().split(' ');
    const amount = Number(payment.amount);
    const data = { orderId, merchantId: config.merchantId, notifyUrl: config.notifyUrl, sandbox: config.sandbox,
      amount: payhere.formatAmount(amount), currency: 'LKR', items: 'FitPod booking',
      firstName: firstName || 'Customer', lastName: rest.join(' ') || '-', email: user.email,
      phone: user.phone || '', address: 'Colombo', city: 'Colombo', country: 'Sri Lanka' };
    data.hash = payhere.generateCheckoutHash({ merchantId: config.merchantId, merchantSecret: config.merchantSecret, orderId, amount, currency: 'LKR' });
    return successResponse(res, 'PayHere booking payment created.', data, 201);
  } catch (error) { next(error); }
};

const getPayherePayment = async (req, res, next) => {
  try {
    const result = await bookingRepository.getPayhereBookingPayment({ orderId: req.params.orderId, userId: req.user.id });
    if (!result) return res.status(404).json({ success: false, message: 'Booking payment not found.' });
    return successResponse(res, 'Booking payment status retrieved.', result);
  } catch (error) { next(error); }
};

const getMyBookings = async (req, res, next) => {
  try {
    const bookings = await bookingService.getMyBookings(req.user.id);
    return successResponse(res, 'Your bookings retrieved successfully.', { bookings });
  } catch (error) {
    next(error);
  }
};

// Release expired booking holds
const releaseExpiredBookingHolds = async (req, res, next) => {
  try {
    const expiredCount =
      await bookingService.releaseExpiredBookingHolds();

    return successResponse(
      res,
      'Expired booking holds processed successfully.',
      { expiredCount }
    );
  } catch (error) {
    next(error);
  }
};

module.exports = {
  getBookingDurations,
  getAvailability,
  createBooking,
  getBookingById,
  payWithWallet,
  cancelBooking,
  cancelPaid,
  createPayherePayment,
  getPayherePayment,
  getMyBookings,
  releaseExpiredBookingHolds,
};
