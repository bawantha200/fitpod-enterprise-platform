const express = require('express');
const bookingController = require('../controllers/bookingController');
const bookingPayhereController = require('../controllers/bookingPayhereController');
const { availabilityQueryValidators, createBookingValidators } = require('../validators/bookingValidators');
const validateRequest = require('../middleware/validateRequest');
const requireCustomerAuth = require('../middleware/requireCustomerAuth');


const router = express.Router();

// Customer -> backend

// PayHere server-to-server callback for direct booking payments.
router.post(
  '/payhere/notify',
  express.urlencoded({ extended: false }),
  bookingPayhereController.payhereNotify
);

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

// Charge an existing booking hold to the authenticated customer's wallet.
router.post('/:bookingId/pay-wallet', requireCustomerAuth, bookingController.payWithWallet);
router.post('/:bookingId/cancel', requireCustomerAuth, bookingController.cancelBooking);
router.post('/:bookingId/cancel-paid', requireCustomerAuth, bookingController.cancelPaid);

// Create or resume the PayHere checkout for an existing booking hold.
router.post('/:bookingId/payhere', requireCustomerAuth, bookingPayhereController.createCheckout);
router.get('/:bookingId/payhere-status', requireCustomerAuth, bookingPayhereController.getCheckoutStatus);

// Get logged-in customer's bookings
router.get('/my', requireCustomerAuth, bookingController.getMyBookings);

// Get booking details (Authenticated customer)
router.get('/:bookingId', requireCustomerAuth, bookingController.getBookingById);

// Charge an authenticated customer's wallet for an existing booking hold.
router.post(
  '/:bookingId/payhere',
  requireCustomerAuth,
  bookingController.createPayherePayment
);

router.post(
  '/:bookingId/pay-wallet',
  requireCustomerAuth,
  bookingController.payWithWallet
);

module.exports = router;
