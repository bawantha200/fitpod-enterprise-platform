const express = require('express');
const bookingController = require('../controllers/bookingController');
const { availabilityQueryValidators, createBookingValidators } = require('../validators/bookingValidators');
const validateRequest = require('../middleware/validateRequest');
const requireCustomerAuth = require('../middleware/requireCustomerAuth');


const router = express.Router();

// Customer -> backend

// Read-only list of active booking durations.
router.get('/durations', bookingController.getBookingDurations);

// Read-only availability for an exact date, pod, and configured duration.
router.get(
  '/availability',
  availabilityQueryValidators,
  validateRequest,
  bookingController.getAvailability
);

// Create booking hold (Authenticated customer)
router.post('/', requireCustomerAuth, createBookingValidators, validateRequest, bookingController.createBooking);

// Get logged-in customer's bookings
router.get(
  '/my',
  requireCustomerAuth,
  bookingController.getMyBookings
);

// Get booking details (Authenticated customer)
router.get('/:bookingId', requireCustomerAuth, bookingController.getBookingById);

module.exports = router;
