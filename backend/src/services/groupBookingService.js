const bookingRepository = require('../repositories/bookingRepository');
const bookingService = require('./bookingService');

const createServiceError = (message, statusCode = 400) => {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
};

const isUuid = (value) => typeof value === 'string' &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);

const createGroupBooking = async ({
  userId,
  podId,
  durationId,
  startTime,
  inviteeCustomerProfileIds,
}, { repository = bookingRepository } = {}) => {
  if (!userId) throw createServiceError('Authentication required.', 401);
  if (!isUuid(podId)) throw createServiceError('A valid podId is required.', 400);
  if (!isUuid(durationId)) throw createServiceError('A valid durationId is required.', 400);
  if (typeof startTime !== 'string' || !/(?:Z|[+-]\d{2}:\d{2})$/i.test(startTime)) {
    throw createServiceError('Start time must include a timezone.', 400);
  }
  if (!Array.isArray(inviteeCustomerProfileIds) || inviteeCustomerProfileIds.length < 1) {
    throw createServiceError('At least one invitee is required.', 400);
  }
  if (inviteeCustomerProfileIds.some((id) => !isUuid(id))) {
    throw createServiceError('Each invitee customer profile ID must be a valid UUID.', 400);
  }
  if (new Set(inviteeCustomerProfileIds.map((id) => id.toLowerCase())).size !== inviteeCustomerProfileIds.length) {
    throw createServiceError('Duplicate invitees are not allowed.', 400);
  }

  const startDate = new Date(startTime);
  if (Number.isNaN(startDate.getTime())) throw createServiceError('Invalid booking date or time.', 400);
  const organizerId = await repository.getCustomerProfileId(userId);
  if (!organizerId) throw createServiceError('Customer profile not found.', 404);
  if (inviteeCustomerProfileIds.some((id) => id.toLowerCase() === String(organizerId).toLowerCase())) {
    throw createServiceError('The organizer cannot invite themselves.', 400);
  }

  const created = await repository.createGroupBooking({
    organizerId,
    inviteeCustomerProfileIds,
    podId,
    startTime: startDate.toISOString(),
    validateAndPrice: bookingService.createBookingPriceValidator({ startDate, podId, durationId, repository }),
  });
  return {
    booking: created.booking,
    duration: {
      id: created.durationId,
      label: created.durationLabel,
      durationMinutes: created.durationMinutes,
    },
    pricing: { totalAmount: Number(created.totalAmount), segments: created.pricingSegments },
    participants: created.participants,
    groupState: 'INVITING',
  };
};

const getGroupState = (booking, participants) => {
  if (booking.status === 'CANCELLED') return 'CANCELLED';
  if (booking.status === 'EXPIRED' || booking.is_expired === true) return 'EXPIRED';
  if (booking.status === 'COMPLETED' || booking.payment_status === 'COMPLETED') return 'COMPLETED';
  if (
    booking.status === 'PENDING' &&
    booking.payment_status === 'PENDING' &&
    booking.is_expired === false &&
    participants.length > 0 &&
    participants.every((participant) => participant.status === 'ACCEPTED')
  ) {
    return 'READY_FOR_PAYMENT';
  }
  return 'INVITING';
};

const listGroupInvitations = async (userId, { repository = bookingRepository } = {}) => {
  if (!userId) throw createServiceError('Authentication required.', 401);
  const customerId = await repository.getCustomerProfileId(userId);
  if (!customerId) throw createServiceError('Customer profile not found.', 404);
  return repository.listGroupInvitations(customerId);
};

const getGroupBookingDetails = async (bookingId, userId, { repository = bookingRepository } = {}) => {
  if (!userId) throw createServiceError('Authentication required.', 401);
  const customerId = await repository.getCustomerProfileId(userId);
  if (!customerId) throw createServiceError('Group booking not found.', 404);
  const booking = await repository.getGroupBookingDetails(bookingId, customerId);
  if (!booking) throw createServiceError('Group booking not found.', 404);
  return { ...booking, groupState: getGroupState(booking, booking.participants) };
};

const respondToGroupInvitation = async (bookingId, userId, response, { repository = bookingRepository } = {}) => {
  if (!userId) throw createServiceError('Authentication required.', 401);
  const customerId = await repository.getCustomerProfileId(userId);
  if (!customerId) throw createServiceError('Invitation not found.', 404);
  const result = await repository.respondToGroupInvitation({ bookingId, customerId, response });
  if (result.error) throw createServiceError(result.error, result.statusCode);
  return result;
};

const cancelGroupBooking = async (bookingId, userId, { repository = bookingRepository } = {}) => {
  if (!userId) throw createServiceError('Authentication required.', 401);
  const organizerId = await repository.getCustomerProfileId(userId);
  if (!organizerId) throw createServiceError('Group booking not found.', 404);
  const result = await repository.cancelGroupBooking({ bookingId, organizerId });
  if (result.error) throw createServiceError(result.error, result.statusCode);
  return result;
};

module.exports = {
  createGroupBooking,
  listGroupInvitations,
  getGroupBookingDetails,
  respondToGroupInvitation,
  cancelGroupBooking,
};
