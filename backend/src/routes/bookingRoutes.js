const express = require('express');
const bookingController = require('../controllers/bookingController');
const authenticateToken = require('../middleware/authMiddleware');

const router = express.Router();

// Customer -> backend

// Create booking hold (Authenticated customer)
router.post('/', authenticateToken, bookingController.createBooking);

// Get booking details (Authenticated customer)
router.get('/:bookingId', authenticateToken, bookingController.getBookingById);

module.exports = router;
