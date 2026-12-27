const express = require('express');
const groupBookingController = require('../controllers/groupBookingController');
const { requireCustomerAuth } = require('../../customer-identity/index');
const validateRequest = require('../../../shared/http/validateRequest');
const { isActiveBookingCustomer } = require('../repositories/bookingRepository');
const { requireFinancialAvailability } = require('../../../shared/http/financialMaintenance');
const {
  createGroupBookingValidators,
  groupEligibilityValidators,
  bookingIdValidator,
  invitationIdValidator,
  invitationResponseValidators,
} = require('../validators/groupBookingValidators');

const fields = require('../validators/customerFields');
const router = express.Router();

router.use(requireCustomerAuth);
router.use((req, res, next) => req.method === 'POST' ? requireFinancialAvailability(req, res, next) : next());
router.use(async (req, res, next) => {
  if (!await isActiveBookingCustomer(req.user.id)) {
    return res.status(403).json({ success: false, message: 'An active customer account is required.' });
  }
  return next();
});
router.post('/', fields.group, createGroupBookingValidators, validateRequest, groupBookingController.createGroupBooking);
router.get('/capabilities', fields.empty, groupBookingController.capabilities);
router.get('/friends', fields.empty, groupBookingController.listAcceptedFriends);
router.post('/friends/eligibility', fields.eligibility, groupEligibilityValidators, validateRequest, groupBookingController.getFriendWalletEligibility);
router.get('/invitations', fields.empty, groupBookingController.listInvitations);
router.get('/invitations/:invitationId', invitationIdValidator, validateRequest, fields.empty, groupBookingController.getReceivedInvitation);
router.post('/:bookingId/invitations/respond', fields.response, invitationResponseValidators, validateRequest, groupBookingController.respondToInvitation);
router.post('/:bookingId/invitations/:invitationId/cancel', bookingIdValidator, invitationIdValidator, validateRequest, fields.empty, groupBookingController.cancelGroupInvitation);
router.post('/:bookingId/cancel', bookingIdValidator, validateRequest, fields.empty, groupBookingController.cancelGroupBooking);
router.get('/:bookingId', bookingIdValidator, validateRequest, fields.empty, groupBookingController.getGroupBooking);

module.exports = router;
