const express = require('express');
const bookingController = require('../controllers/bookingController');
const bookingPayhereController = require('../controllers/bookingPayhereController');
const { availabilityQueryValidators, createBookingValidators } = require('../validators/bookingValidators');
const validateRequest = require('../../../shared/http/validateRequest');
const { requireCustomerAuth } = require('../../customer-identity/index');
const { requireFinancialAvailability } = require('../../../shared/http/financialMaintenance');


const fields = require('../validators/customerFields');
const router = express.Router();

// Customer -> backend

// PayHere server-to-server callback for direct booking payments.
router.post(
  '/payhere/notify',
  express.urlencoded({ extended: false }),
  bookingPayhereController.payhereNotify
);

// Read-only list of active booking durations.
router.get('/durations', fields.durations, bookingController.getBookingDurations);

// Read-only availability for an exact date, pod, and configured duration.
router.get(
  '/availability',
  fields.availability,
  availabilityQueryValidators,
  validateRequest,
  bookingController.getAvailability
);

// Create booking hold (Authenticated customer)
router.post('/', requireCustomerAuth, requireFinancialAvailability, fields.solo, createBookingValidators, validateRequest, bookingController.createBooking);

// Charge an existing booking hold to the authenticated customer's wallet.
router.post('/:bookingId/pay-wallet', requireCustomerAuth, requireFinancialAvailability, fields.empty, bookingController.payWithWallet);
router.post('/:bookingId/cancel', requireCustomerAuth, requireFinancialAvailability, fields.empty, bookingController.cancelBooking);
router.post('/:bookingId/cancel-paid', requireCustomerAuth, requireFinancialAvailability, fields.empty, bookingController.cancelPaid);

// Create or resume the PayHere checkout for an existing booking hold.
router.post('/:bookingId/payhere', requireCustomerAuth, requireFinancialAvailability, fields.checkout, bookingPayhereController.createCheckout);
router.get('/:bookingId/payhere-status', requireCustomerAuth, requireFinancialAvailability, fields.paymentStatus, bookingPayhereController.getCheckoutStatus);

// Get logged-in customer's bookings
router.get('/my', requireCustomerAuth, fields.empty, bookingController.getMyBookings);

const access = require('../access/demoAccess').createAccess(require('../repositories/bookingRepository'));
router.get('/:bookingId/access/history', requireCustomerAuth, fields.empty, access.history);
router.get('/:bookingId/access/status', requireCustomerAuth, fields.empty, access.status);
router.get('/:bookingId/access', requireCustomerAuth, fields.empty, access.read);
router.post('/:bookingId/access', requireCustomerAuth, access.request);

// Get booking details (Authenticated customer)
router.get('/:bookingId', requireCustomerAuth, fields.empty, bookingController.getBookingById);

module.exports = router;
