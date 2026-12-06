const bookingService = require('../services/bookingService');
const { cancelPaidBooking } = require('../services/paidBookingCancellationService');
const { successResponse } = require('../utils/apiResponse');

const getBookingDurations = async (req, res, next) => {
  try {
    const durations = await bookingService.getBookingDurations();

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
  getMyBookings,
  releaseExpiredBookingHolds,
};
