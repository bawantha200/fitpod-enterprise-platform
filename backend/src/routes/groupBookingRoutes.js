const express = require('express');
const groupBookingController = require('../controllers/groupBookingController');
const requireCustomerAuth = require('../middleware/requireCustomerAuth');
const validateRequest = require('../middleware/validateRequest');
const {
  createGroupBookingValidators,
  bookingIdValidator,
  invitationResponseValidators,
} = require('../validators/groupBookingValidators');

const router = express.Router();

router.use(requireCustomerAuth);
router.post('/', createGroupBookingValidators, validateRequest, groupBookingController.createGroupBooking);
router.get('/invitations', groupBookingController.listInvitations);
router.post('/:bookingId/invitations/respond', invitationResponseValidators, validateRequest, groupBookingController.respondToInvitation);
router.post('/:bookingId/cancel', bookingIdValidator, validateRequest, groupBookingController.cancelGroupBooking);
router.get('/:bookingId', bookingIdValidator, validateRequest, groupBookingController.getGroupBooking);

module.exports = router;
