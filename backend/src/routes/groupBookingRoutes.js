const express = require('express');
const groupBookingController = require('../controllers/groupBookingController');
const requireCustomerAuth = require('../middleware/requireCustomerAuth');
const validateRequest = require('../middleware/validateRequest');
const {
  createGroupBookingValidators,
  groupEligibilityValidators,
  bookingIdValidator,
  invitationIdValidator,
  invitationResponseValidators,
} = require('../validators/groupBookingValidators');

const router = express.Router();

router.use(requireCustomerAuth);
router.post('/', createGroupBookingValidators, validateRequest, groupBookingController.createGroupBooking);
router.get('/friends', groupBookingController.listAcceptedFriends);
router.post('/friends/eligibility', groupEligibilityValidators, validateRequest, groupBookingController.getFriendWalletEligibility);
router.get('/invitations', groupBookingController.listInvitations);
router.get('/invitations/:invitationId', invitationIdValidator, validateRequest, groupBookingController.getReceivedInvitation);
router.post('/:bookingId/invitations/respond', invitationResponseValidators, validateRequest, groupBookingController.respondToInvitation);
router.post('/:bookingId/cancel', bookingIdValidator, validateRequest, groupBookingController.cancelGroupBooking);
router.get('/:bookingId', bookingIdValidator, validateRequest, groupBookingController.getGroupBooking);

module.exports = router;
