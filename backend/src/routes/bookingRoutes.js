const express = require('express');
const bookingController = require('../controllers/bookingController');


const router = express.Router();

// Customer -> backend

// Create booking hold (Authenticated customer)
router.post('/', bookingController.createBooking);

// Get booking details (Authenticated customer)
router.get('/:bookingId', bookingController.getBookingById);

module.exports = router;
