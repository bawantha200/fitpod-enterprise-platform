const express = require('express');
const groupBookingController = require('../controllers/groupBookingController');
const { requireCustomerAuth } = require('../../customer-identity/index');
const validateRequest = require('../../../shared/http/validateRequest');
const { isActiveBookingCustomer } = require('../repositories/bookingRepository');
const {
  createGroupBookingValidators,
  groupEligibilityValidators,
  bookingIdValidator,
  invitationIdValidator,
  invitationResponseValidators,
} = require('../validators/groupBookingValidators');

const router = express.Router();

router.use(requireCustomerAuth);
router.use(async (req, res, next) => {
  if (!await isActiveBookingCustomer(req.user.id)) {
    return res.status(403).json({ success: false, message: 'An active customer account is required.' });
  }
  return next();
});
router.post('/', createGroupBookingValidators, validateRequest, groupBookingController.createGroupBooking);
router.get('/capabilities', groupBookingController.capabilities);
router.get('/friends', groupBookingController.listAcceptedFriends);
router.post('/friends/eligibility', groupEligibilityValidators, validateRequest, groupBookingController.getFriendWalletEligibility);
router.get('/invitations', groupBookingController.listInvitations);
router.get('/invitations/:invitationId', invitationIdValidator, validateRequest, groupBookingController.getReceivedInvitation);
router.post('/:bookingId/invitations/respond', invitationResponseValidators, validateRequest, groupBookingController.respondToInvitation);
router.post('/:bookingId/invitations/:invitationId/cancel', bookingIdValidator, invitationIdValidator, validateRequest, groupBookingController.cancelGroupInvitation);
router.post('/:bookingId/cancel', bookingIdValidator, validateRequest, groupBookingController.cancelGroupBooking);
router.get('/:bookingId', bookingIdValidator, validateRequest, groupBookingController.getGroupBooking);

module.exports = router;
