const bookingService = require('../services/bookingService');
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
      await bookingService.getBookingById(bookingId, userId);

    return successResponse(
      res,
      'Booking details retrieved successfully.',
      booking
    );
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
  releaseExpiredBookingHolds,
};
