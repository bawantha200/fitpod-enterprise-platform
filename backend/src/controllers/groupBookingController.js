const groupBookingService = require('../services/groupBookingService');
const { successResponse } = require('../utils/apiResponse');

const createGroupBooking = async (req, res, next) => {
  try {
    const result = await groupBookingService.createGroupBooking({
      userId: req.user?.id,
      podId: req.body.podId,
      durationId: req.body.durationId,
      startTime: req.body.startTime,
      inviteeCustomerProfileIds: req.body.inviteeCustomerProfileIds,
    });
    return successResponse(res, 'Group booking created successfully.', result, 201);
  } catch (error) {
    return next(error);
  }
};

const listInvitations = async (req, res, next) => {
  try {
    const result = await groupBookingService.listGroupInvitations(req.user?.id);
    return successResponse(res, 'Group booking invitations retrieved successfully.', result);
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
  getGroupBooking,
  respondToInvitation,
  cancelGroupBooking,
};
