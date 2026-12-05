const groupBookingService = require('../services/groupBookingService');
const { successResponse } = require('../utils/apiResponse');

const createGroupBooking = (_req, _res, next) => next(Object.assign(
  new Error('Group booking is unavailable while split wallet payments are being prepared.'),
  { statusCode: 503 }
));

const listInvitations = async (req, res, next) => {
  try {
    const result = await groupBookingService.listGroupInvitations(req.user?.id);
    return successResponse(res, 'Group booking invitations retrieved successfully.', result);
  } catch (error) {
    return next(error);
  }
};

const listAcceptedFriends = async (req, res, next) => {
  try {
    const result = await groupBookingService.listAcceptedBookingFriends(req.user?.id);
    return successResponse(res, 'Eligible booking friends retrieved successfully.', result);
  } catch (error) {
    return next(error);
  }
};

const getFriendWalletEligibility = async (req, res, next) => {
  try {
    res.set('Cache-Control', 'private, no-store');
    const { podId, durationId, startTime, participantCount } = req.body;
    const friends = await groupBookingService.getFriendWalletEligibility({
      userId: req.user.id, podId, durationId, startTime, participantCount,
    });
    return successResponse(res, 'Friend eligibility preview.', friends);
  } catch (error) {
    return next(error);
  }
};

const getReceivedInvitation = async (req, res, next) => {
  try {
    const result = await groupBookingService.getReceivedInvitation(req.params.invitationId, req.user?.id);
    return successResponse(res, 'Group booking invitation retrieved successfully.', result);
  } catch (error) {
    return next(error);
  }
};

const getGroupBooking = async (req, res, next) => {
  try {
    const result = await groupBookingService.getGroupBookingDetails(req.params.bookingId, req.user?.id);
    return successResponse(res, 'Group booking retrieved successfully.', result);
  } catch (error) {
    return next(error);
  }
};

const respondToInvitation = async (req, res, next) => {
  try {
    const result = await groupBookingService.respondToGroupInvitation(
      req.params.bookingId,
      req.user?.id,
      req.body.response
    );
    return successResponse(res, 'Group booking invitation response recorded.', result);
  } catch (error) {
    return next(error);
  }
};

const cancelGroupBooking = async (req, res, next) => {
  try {
    const result = await groupBookingService.cancelGroupBooking(req.params.bookingId, req.user?.id);
    return successResponse(res, 'Group booking cancelled successfully.', result);
  } catch (error) {
    return next(error);
  }
};

module.exports = {
  createGroupBooking,
  listInvitations,
  listAcceptedFriends,
  getFriendWalletEligibility,
  getReceivedInvitation,
  getGroupBooking,
  respondToInvitation,
  cancelGroupBooking,
};
