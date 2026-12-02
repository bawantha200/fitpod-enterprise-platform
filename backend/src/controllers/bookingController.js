const bookingService = require('../services/bookingService');
const { successResponse } = require('../utils/apiResponse');

// Create a temporary booking hold
const createBooking = async (req, res, next) => {
  try {
    const userId = req.user.id;

    const {
      bookingType,
      startTime,
      duration,
    } = req.body;

    const result = await bookingService.createBooking({
      userId,
      bookingType,
      startTime,
      duration,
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

    const booking = await bookingService.getBookingById(bookingId, req.user.id);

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
  createBooking,
  getBookingById,
  payWithWallet,
  getMyBookings,
  releaseExpiredBookingHolds,
};
