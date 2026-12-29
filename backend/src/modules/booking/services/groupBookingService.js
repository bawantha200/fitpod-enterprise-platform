const bookingRepository = require('../repositories/bookingRepository');
const bookingService = require('./bookingService');
const walletRepository = require('../../payments/index');
const { financialMaintenanceEnabled } = require('../../../shared/http/financialMaintenance');
const { toCents, toDecimal, splitGroupTotal } = require('../../../shared/money/groupBookingMoney');
const { createHash, randomUUID } = require('node:crypto');
const twoRound = require('../repositories/twoRoundGroupRepository');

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
  selectionKey,
  startTime,
  inviteeCustomerProfileIds,
  requestKey,
  amountCents,
}, { repository = bookingRepository, executor } = {}) => {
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

  let exactRequest;
  const invitees = inviteeCustomerProfileIds.map((id) => id.toLowerCase()).sort();
  if (executor) {
    if (!isUuid(requestKey) || !Number.isSafeInteger(amountCents) || amountCents <= 0) throw createServiceError('Exact wallet authorization is required.');
    exactRequest = {
      key: requestKey, amountCents, fingerprint: createHash('sha256').update(JSON.stringify([
        organizerId, podId, durationId, startDate.toISOString(), invitees, amountCents,
      ])).digest('hex'),
    };
  }
  const replay = async () => {
    if (!exactRequest) return null;
    const { rows } = await executor.query(
      `SELECT b.*, g.request_fingerprint FROM group_booking_workflows g JOIN bookings b ON b.id = g.booking_id
         WHERE g.request_key = $1 AND b.customer_id = $2`, [exactRequest.key, organizerId]
    );
    if (!rows[0]) return null;
    if (rows[0].request_fingerprint !== exactRequest.fingerprint) throw createServiceError('This request key has already been used.', 409);
    const { request_fingerprint: _ignored, ...booking } = rows[0];
    return { booking, replayed: true };
  };
  const previous = await replay();
  if (previous) return previous;
  const params = {
    organizerId,
    inviteeCustomerProfileIds: invitees,
    podId,
    startTime: startDate.toISOString(),
    validateAndPrice: bookingService.createBookingPriceValidator({ startDate, podId, durationId, repository, selectionKey }),
    ...(exactRequest && { exactRequest }),
  };
  let created;
  try { created = await repository.createGroupBooking(params, executor); }
  catch (error) {
    const existing = ['23505'].includes(error.code) || error.statusCode === 409 ? await replay() : null;
    if (existing) return existing;
    throw error;
  }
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
  return rows.flatMap((row) => {
    const workflow = workflows?.get(row.booking_id);
    if (row.is_organizer && !(workflow?.protocol_version === 2 && workflow.round_number === 2 && workflow.phase !== 'REVIEW')) return [];
    if (!workflow) return row;
    const deadline = workflow.round_number === 2 ? workflow.confirmation_expires_at : workflow.invitation_expires_at;
    return { ...row, actionable: workflow.protocol_version === 2 && workflow.phase === 'INVITING' && !workflow.legacy_round_two && row.actionable
      && Date.parse(deadline) > Date.parse(row.server_now),
      participant_count: workflow.round_number === 2 && row.booking_status === 'PENDING' ? row.active_participant_count : row.participant_count,
      group_round: workflow.round_number, group_phase: workflow.phase, group_deadline: deadline };
  });
};

const listAcceptedBookingFriends = async (userId, { repository = bookingRepository } = {}) => {
  if (!userId) throw createServiceError('Authentication required.', 401);
  const customerId = await repository.getCustomerProfileId(userId);
  if (!customerId) throw createServiceError('Customer profile not found.', 404);
  return repository.listAcceptedBookingFriends(customerId);
};

const getFriendWalletEligibility = async ({ userId, podId, durationId, startTime, participantCount, selectedCount, selectedFriendIds }, {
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
  if (selectedFriendIds !== undefined) {
    const eligibleIds = new Set(friends.map((friend) => friend.id));
    if (!Array.isArray(selectedFriendIds) || selectedFriendIds.length + 1 > Number(context.pod.capacity)
      || new Set(selectedFriendIds).size !== selectedFriendIds.length
      || selectedFriendIds.some((id) => !eligibleIds.has(id))) throw createServiceError('Invalid selected friends.');
    const totalCents = toCents(quote.totalAmount);
    const current = splitGroupTotal(totalCents, organizerId, selectedFriendIds);
    const selectedShares = new Map(current.map(({ customerId, amountCents }) => [customerId, amountCents]));
    const canAdd = current.length < Number(context.pod.capacity);
    const candidates = friends.flatMap(({ id }) => {
      if (selectedShares.has(id)) return [{ customerId: id, amountCents: selectedShares.get(id) }];
      if (!canAdd) return [];
      return splitGroupTotal(totalCents, organizerId, [...selectedFriendIds, id]).filter((share) => share.customerId === id);
    });
    const exact = await wallets.getExactBookingWalletEligibility([current[0], ...candidates]);
    return { friends: friends.map(({ id, name }) => ({ id, name, available: exact.has(id) })),
      totalCents, participantCount: current.length, organizerShareCents: current[0].amountCents,
      organizerAvailable: exact.has(organizerId), requestKey: randomUUID() };
  }
  const eligible = await wallets.getBookingWalletEligibility(friends.map(({ id }) => id), threshold);
  const rows = friends.map(({ id, name }) => ({ id, name, available: eligible.has(id) }));
  if (selectedCount === undefined) return rows;
  const size = Number(selectedCount);
  if (!Number.isInteger(size) || size < 1 || size > Number(context.pod.capacity)) throw createServiceError('Invalid selected participant count.');
  const organizerShareCents = Math.ceil(toCents(quote.totalAmount) / size);
  const funded = await wallets.getBookingWalletEligibility([organizerId], organizerShareCents);
  return { friends: rows, totalCents: toCents(quote.totalAmount), participantCount: size,
    organizerShareCents, organizerAvailable: funded.has(organizerId), requestKey: randomUUID() };
};

const getDetailsForCustomer = async (bookingId, customerId, repository) => {
  const booking = await repository.getGroupBookingDetails(bookingId, customerId);
  if (!booking) throw createServiceError('Group booking not found.', 404);
  const workflow = await repository.getGroupWorkflowView?.(bookingId);
  const isOrganizer = booking.customer_id === customerId;
  const participant = booking.participants.find((item) => item.customer_id === customerId);
  const twoRounds = workflow?.protocol_version === 2;
  const deadline = workflow?.round_number === 2 ? workflow.confirmation_expires_at : workflow?.invitation_expires_at;
  const updatedRequest = twoRounds && workflow.round_number === 2 && workflow.phase === 'INVITING' && !workflow.legacy_round_two;
  const roundOpen = workflow?.phase === 'INVITING' && (workflow.round_number === 1 || updatedRequest);
  const financialAvailable = !financialMaintenanceEnabled();
  const actionable = financialAvailable && (!workflow || (twoRounds && roundOpen && Date.parse(deadline) > Date.parse(booking.server_now)))
    && (!isOrganizer || updatedRequest) && participant?.status === 'PENDING' && booking.status === 'PENDING'
    && booking.payment_status === 'PENDING' && booking.is_expired === false;
  const walletEligible = twoRounds && actionable
    ? (await walletRepository.getBookingWalletEligibility([customerId], toCents(participant.split_amount))).has(customerId)
    : undefined;
  return {
    ...booking,
    ...(booking.group_paid != null && booking.status === 'PENDING' && !booking.is_expired &&
        toCents(booking.group_paid) <= toCents(booking.total_amount)
      ? { group_remaining: toDecimal(toCents(booking.total_amount) - toCents(booking.group_paid)) }
      : booking.payment_status === 'COMPLETED' && booking.group_paid != null &&
          toCents(booking.group_paid) === toCents(booking.total_amount) ? { group_remaining: '0.00' } : {}),
    ...(workflow && { workflow }),
    groupState: twoRounds && booking.status === 'PENDING' && workflow.ready_at
      ? 'PROCESSING' : getGroupState(booking, booking.participants),
    viewer: {
      customerId,
      isOrganizer,
      invitationId: isOrganizer && workflow?.round_number !== 2 ? null : participant?.invitation_id || null,
      invitationStatus: isOrganizer && workflow?.round_number !== 2 ? null : participant?.status || null,
      canCancelInvitations: Boolean(financialAvailable && isOrganizer && twoRounds && workflow.round_number === 1 && roundOpen
        && booking.status === 'PENDING' && Date.parse(deadline) > Date.parse(booking.server_now)),
      splitAmount: participant?.split_amount ?? null,
      deadline,
      actionable,
      ...(walletEligible !== undefined && { walletEligible }),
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
  const details = await getDetailsForCustomer(bookingId, customerId, repository);
  if (details.viewer.isOrganizer && !(details.workflow?.protocol_version === 2 && details.workflow.round_number === 2
    && details.workflow.phase !== 'REVIEW' && !details.workflow.legacy_round_two)) {
    throw createServiceError('Invitation not found.', 404);
  }
  return details;
};

const respondToGroupInvitation = async (bookingId, userId, response, { repository = bookingRepository, executor, round, amountCents } = {}) => {
  if (!userId) throw createServiceError('Authentication required.', 401);
  const customerId = await repository.getCustomerProfileId(userId);
  if (!customerId) throw createServiceError('Invitation not found.', 404);
  const workflow = await repository.getGroupWorkflowView?.(bookingId);
  if (workflow) {
    const booking = await repository.getGroupBookingDetails(bookingId, customerId);
    if (!booking?.participants.some((person) => person.customer_id === customerId) || (booking.customer_id === customerId && round !== 2)) {
      throw createServiceError('Invitation not found.', 404);
    }
    if (!executor || workflow.protocol_version !== 2) throw createServiceError('Group wallet authorization is not available yet.', 503);
    const result = await twoRound.respondTwoRound({ bookingId, customerId, round, response, amountCents }, executor);
    if (result.ready) {
      try { return await twoRound.processTwoRound(bookingId, executor); }
      catch (error) { console.error('Group settlement queued for retry.', { code: error.code }); }
    }
    return result;
  }
  const result = await repository.respondToGroupInvitation({ bookingId, customerId, response });
  if (result.error) throw createServiceError(result.error, result.statusCode);
  return result;
};

const cancelGroupBooking = async (bookingId, userId, { repository = bookingRepository, executor } = {}) => {
  if (!userId) throw createServiceError('Authentication required.', 401);
  const organizerId = await repository.getCustomerProfileId(userId);
  if (!organizerId) throw createServiceError('Group booking not found.', 404);
  const workflow = await repository.getGroupWorkflowView?.(bookingId);
  if (workflow?.protocol_version === 2) {
    if (!executor) throw createServiceError('Group Booking is unavailable.', 503);
    return twoRound.cancelTwoRound({ bookingId, customerId: organizerId }, executor);
  }
  const result = await repository.cancelGroupBooking({ bookingId, organizerId });
  if (result.error) throw createServiceError(result.error, result.statusCode);
  return result;
};

const cancelGroupInvitation = async (bookingId, invitationId, userId, executor) => {
  if (!executor) throw createServiceError('Group Booking is unavailable.', 503);
  const customerId = await bookingRepository.getCustomerProfileId(userId);
  if (!customerId) throw createServiceError('Group booking not found.', 404);
  return twoRound.respondTwoRound({ bookingId, customerId, round: 1, response: 'DECLINED', cancelledInvitationId: invitationId }, executor);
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
  cancelGroupInvitation,
};
