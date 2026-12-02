const express = require('express');
const bookingController = require('../controllers/bookingController');
const requireAuth = require('../middleware/requireAuth');

const router = express.Router();
console.log('Booking routes loaded');
// Customer -> backend

// Create booking hold
router.post('/', requireAuth, bookingController.createBooking);
router.get('/mine', requireAuth, bookingController.getMyBookings);
router.post('/:bookingId/pay-wallet', requireAuth, bookingController.payWithWallet);

// Get booking details
router.get('/:bookingId', requireAuth, bookingController.getBookingById);

module.exports = router;
