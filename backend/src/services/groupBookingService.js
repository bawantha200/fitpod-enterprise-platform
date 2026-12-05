const bookingRepository = require('../repositories/bookingRepository');
const bookingService = require('./bookingService');
const walletRepository = require('../repositories/walletRepository');
const { toCents } = require('../utils/groupBookingMoney');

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
  const rows = await repository.listGroupInvitations(customerId);
  const workflows = await repository.getGroupWorkflowViews?.(rows.map((row) => row.booking_id));
  return rows.map((row) => {
    const workflow = workflows?.get(row.booking_id);
    return workflow ? { ...row, actionable: false, group_phase: workflow.phase, group_deadline: workflow.phase === 'REVIEW'
      ? workflow.confirmation_expires_at : workflow.invitation_expires_at } : row;
  });
};

const listAcceptedBookingFriends = async (userId, { repository = bookingRepository } = {}) => {
  if (!userId) throw createServiceError('Authentication required.', 401);
  const customerId = await repository.getCustomerProfileId(userId);
  if (!customerId) throw createServiceError('Customer profile not found.', 404);
  return repository.listAcceptedBookingFriends(customerId);
};

const getFriendWalletEligibility = async ({ userId, podId, durationId, startTime, participantCount }, {
  repository = bookingRepository, wallets = walletRepository, priceValidator = bookingService.createBookingPriceValidator,
} = {}) => {
  if (!userId) throw createServiceError('Authentication required.', 401);
  const startDate = new Date(startTime);
  const count = Number(participantCount);
  if (!isUuid(podId) || !isUuid(durationId) || !Number.isFinite(startDate.getTime()) || !Number.isInteger(count) || count < 2) {
    throw createServiceError('A valid session and group size are required.');
  }
  const organizerId = await repository.getCustomerProfileId(userId);
  if (!organizerId) throw createServiceError('Customer profile not found.', 404);
  try {
    if (!await repository.consumeGroupEligibilityQuota(organizerId)) {
      throw createServiceError('Too many eligibility checks. Please try again later.', 429);
    }
  } catch (error) {
    if (error.code === '42P01') throw createServiceError('Wallet eligibility preview is not available yet.', 503);
    throw error;
  }
  const context = await repository.getGroupQuoteContext(podId);
  if (!context.pod || count > Number(context.pod.capacity)) {
    throw createServiceError('This pod cannot accommodate the selected group size.');
  }
  const quote = await priceValidator({ startDate, podId, durationId, repository })(context);
  // Preview only. Using the higher rounded share avoids choosing eligibility based on who gets a remainder cent.
  const threshold = Math.ceil(toCents(quote.totalAmount) / count);
  const friends = await repository.listAcceptedBookingFriends(organizerId);
  const eligible = await wallets.getBookingWalletEligibility(friends.map(({ id }) => id), threshold);
  return friends.map(({ id, name }) => ({ id, name, available: eligible.has(id) }));
};

const getDetailsForCustomer = async (bookingId, customerId, repository) => {
  const booking = await repository.getGroupBookingDetails(bookingId, customerId);
  if (!booking) throw createServiceError('Group booking not found.', 404);
  const workflow = await repository.getGroupWorkflowView?.(bookingId);
  const isOrganizer = booking.customer_id === customerId;
  const participant = booking.participants.find((item) => item.customer_id === customerId);
  return {
    ...booking,
    ...(workflow && { workflow }),
    groupState: getGroupState(booking, booking.participants),
    viewer: {
      customerId,
      isOrganizer,
      invitationId: isOrganizer ? null : participant?.invitation_id || null,
      invitationStatus: isOrganizer ? null : participant?.status || null,
      splitAmount: participant?.split_amount ?? null,
      actionable: !workflow && !isOrganizer && participant?.status === 'PENDING' && booking.status === 'PENDING'
        && booking.payment_status === 'PENDING' && booking.is_expired === false,
    },
  };
};

const getGroupBookingDetails = async (bookingId, userId, { repository = bookingRepository } = {}) => {
  if (!userId) throw createServiceError('Authentication required.', 401);
  const customerId = await repository.getCustomerProfileId(userId);
  if (!customerId) throw createServiceError('Group booking not found.', 404);
  return getDetailsForCustomer(bookingId, customerId, repository);
};

const getReceivedInvitation = async (invitationId, userId, { repository = bookingRepository } = {}) => {
  if (!userId) throw createServiceError('Authentication required.', 401);
  if (!isUuid(invitationId)) throw createServiceError('A valid invitationId is required.', 400);
  const customerId = await repository.getCustomerProfileId(userId);
  const bookingId = customerId && await repository.findReceivedInvitationBookingId(invitationId, customerId);
  if (!bookingId) throw createServiceError('Invitation not found.', 404);
  return getDetailsForCustomer(bookingId, customerId, repository);
};

const respondToGroupInvitation = async (bookingId, userId, response, { repository = bookingRepository } = {}) => {
  if (!userId) throw createServiceError('Authentication required.', 401);
  const customerId = await repository.getCustomerProfileId(userId);
  if (!customerId) throw createServiceError('Invitation not found.', 404);
  const workflow = await repository.getGroupWorkflowView?.(bookingId);
  if (workflow) {
    const booking = await repository.getGroupBookingDetails(bookingId, customerId);
    if (!booking?.participants.some((person) => person.customer_id === customerId) || booking.customer_id === customerId) {
      throw createServiceError('Invitation not found.', 404);
    }
    throw createServiceError('Group wallet authorization is not available yet.', 503);
  }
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
  listAcceptedBookingFriends,
  getFriendWalletEligibility,
  getReceivedInvitation,
  getGroupBookingDetails,
  respondToGroupInvitation,
  cancelGroupBooking,
};
