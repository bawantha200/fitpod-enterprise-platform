const groupBookingService = require('../services/groupBookingService');
const { successResponse: respond } = require('../../../shared/http/apiResponse');
const { customerBooking } = require('../services/customerOptions');
const successResponse = (res, message, data, status) => respond(res, message, customerBooking(data), status);

const unavailable = () => Object.assign(
  new Error('Group booking is unavailable while split wallet payments are being prepared.'), { statusCode: 503 }
);
const creationExecutor = (req) => {
  const runtime = req.app?.locals?.groupBooking;
  return runtime?.creationEnabled ? runtime.executor : null;
};
const managementExecutor = (req) => req.app?.locals?.groupBooking?.executor || null;
const capabilities = (req, res) => successResponse(res, 'Group booking capabilities.', { twoRounds: Boolean(creationExecutor(req)) });

const createGroupBooking = async (req, res, next) => {
  const executor = creationExecutor(req);
  if (!executor) return next(unavailable());
  try {
    const result = await groupBookingService.createGroupBooking({ ...req.body, userId: req.user.id }, { executor });
    return successResponse(res, 'Group invitations created.', result, result.replayed ? 200 : 201);
  } catch (error) { return next(error); }
};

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
  const executor = creationExecutor(req);
  if (!executor) return next(unavailable());
  try {
    res.set('Cache-Control', 'private, no-store');
    const { podId, durationId, startTime, participantCount, selectedCount, selectedFriendIds } = req.body;
    const friends = await groupBookingService.getFriendWalletEligibility({
      userId: req.user.id, podId, durationId, startTime, participantCount, selectedCount, selectedFriendIds,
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
      req.body.response,
      { executor: managementExecutor(req), round: req.body.round, amountCents: req.body.amountCents }
    );
    return successResponse(res, 'Group booking invitation response recorded.', result);
  } catch (error) {
    return next(error);
  }
};

const cancelGroupBooking = async (req, res, next) => {
  try {
    const result = await groupBookingService.cancelGroupBooking(req.params.bookingId, req.user?.id, { executor: managementExecutor(req) });
    return successResponse(res, 'Group booking cancelled successfully.', result);
  } catch (error) {
    return next(error);
  }
};

const cancelGroupInvitation = async (req, res, next) => {
  try {
    const result = await groupBookingService.cancelGroupInvitation(
      req.params.bookingId, req.params.invitationId, req.user?.id, managementExecutor(req)
    );
    return successResponse(res, 'Invitation cancelled.', result);
  } catch (error) { return next(error); }
};

module.exports = {
  createGroupBooking,
  capabilities,
  cancelGroupInvitation,
  listInvitations,
  listAcceptedFriends,
  getFriendWalletEligibility,
  getReceivedInvitation,
  getGroupBooking,
  respondToInvitation,
  cancelGroupBooking,
};
