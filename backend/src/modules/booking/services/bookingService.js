const bookingRepository = require('../repositories/bookingRepository');
const { getPaidCancellationPreview, getPaidBookingRefund } = require('./paidBookingCancellationService');

// Create an error with an HTTP status code
const createServiceError = (message, statusCode = 400) => {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
};

// Get date/time parts in a specific timezone
const createZonedFormatter = (timezone) => new Intl.DateTimeFormat('en-GB', {
  timeZone: timezone,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  weekday: 'short',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
});

const getZonedParts = (date, timezone, formatter = createZonedFormatter(timezone)) => {
  const parts = formatter.formatToParts(date);

  const values = {};

  for (const part of parts) {
    if (part.type !== 'literal') {
      values[part.type] = part.value;
    }
  }

  return {
    date: `${values.year}-${values.month}-${values.day}`,
    weekday: new Date(
      Date.UTC(
        Number(values.year),
        Number(values.month) - 1,
        Number(values.day)
      )
    ).getUTCDay(),
    hour: Number(values.hour),
    minute: Number(values.minute),
    second: Number(values.second),
  };
};

// Convert database time into minutes
const timeToMinutes = (time) => {
  if (!time) return null;

  const parts = String(time).split(':');

  return Number(parts[0]) * 60 + Number(parts[1]);
};

// Check whether two time intervals overlap
const intervalsOverlap = (start1, end1, start2, end2) => {
  return start1 < end2 && end1 > start2;
};

// Check whether a pricing rule applies at a particular time
const getApplicablePricingRule = (rules, date, timezone, formatter) => {
  const local = getZonedParts(date, timezone, formatter);

  const localTime = local.hour * 60 + local.minute;

  const applicableRules = rules.filter((rule) => {
    const applicableDays = rule.applicable_days || [];

    if (!applicableDays.includes(local.weekday)) {
      return false;
    }

    if (rule.is_default) {
      return true;
    }

    if (!rule.start_time || !rule.end_time) {
      return false;
    }

    const ruleStart = timeToMinutes(rule.start_time);
    const ruleEnd = timeToMinutes(rule.end_time);

    if (ruleStart < ruleEnd) {
      return localTime >= ruleStart && localTime < ruleEnd;
    }

    // Overnight pricing period
    return localTime >= ruleStart || localTime < ruleEnd;
  });

  // Prefer a specific pricing rule over the default rule
  return (
    applicableRules.find((rule) => !rule.is_default) ||
    applicableRules.find((rule) => rule.is_default) ||
    null
  );
};

// Calculate pricing and split it across pricing periods
const calculateBookingPricing = ({
  startDate,
  durationMinutes,
  rules,
  timezone,
}) => {
  const segments = [];

  let currentSegment = null;
  // Keep the formatter local to this quote. Each minute still resolves its own wall time.
  let formatter;

  // Process booking one minute at a time.
  // Adjacent minutes with the same rule are grouped.
  for (let minute = 0; minute < durationMinutes; minute++) {
    const currentTime = new Date(
      startDate.getTime() + minute * 60 * 1000
    );

    formatter ??= createZonedFormatter(timezone);
    const rule = getApplicablePricingRule(
      rules,
      currentTime,
      timezone,
      formatter
    );

    if (!rule) {
      throw Object.assign(createServiceError(
        'Booking price has not been configured for the selected time.',
        503
      ), { code: 'BOOKING_PRICE_UNAVAILABLE' });
    }

    const pricePerHour = Number(rule.price_per_hour);

    if (!Number.isFinite(pricePerHour) || pricePerHour <= 0) {
      throw createServiceError(
        'Invalid booking price configuration.',
        500
      );
    }

    if (!currentSegment || currentSegment.ruleId !== rule.id) {
      currentSegment = {
        ruleId: rule.id,
        ruleName: rule.rule_name,
        startTime: currentTime.toISOString(),
        endTime: new Date(
          currentTime.getTime() + 60 * 1000
        ).toISOString(),
        durationMinutes: 0,
        pricePerHour,
        amount: 0,
      };

      segments.push(currentSegment);
    }

    currentSegment.durationMinutes += 1;

    currentSegment.endTime = new Date(
      currentTime.getTime() + 60 * 1000
    ).toISOString();

    currentSegment.amount =
      currentSegment.durationMinutes * pricePerHour / 60;
  }

  const roundedSegments = segments.map((segment) => ({
    ...segment,
    amount: Number((Math.round((segment.amount + Number.EPSILON) * 100) / 100).toFixed(2)),
  }));
  const totalCents = roundedSegments.reduce(
    (total, segment) => total + Math.round(segment.amount * 100),
    0
  );
  const totalAmount = Number((totalCents / 100).toFixed(2));

  return {
    totalAmount,
    segments: roundedSegments,
  };
};

const validateAvailabilityParameters = ({ date, podId, durationId }) => {
  if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    throw createServiceError('Date must use YYYY-MM-DD format.', 400);
  }

  const parsedDate = new Date(`${date}T00:00:00.000Z`);
  if (
    Number.isNaN(parsedDate.getTime()) ||
    parsedDate.toISOString().slice(0, 10) !== date
  ) {
    throw createServiceError('Date is invalid.', 400);
  }

  const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  if (typeof podId !== 'string' || !uuidPattern.test(podId)) {
    throw createServiceError('A valid podId is required.', 400);
  }
  if (typeof durationId !== 'string' || !uuidPattern.test(durationId)) {
    throw createServiceError('A valid durationId is required.', 400);
  }

  return {
    parsedDate,
    weekday: parsedDate.getUTCDay(),
  };
};

// Interpret a local date and minute-of-day in the configured timezone. The
// iteration also avoids relying on the server or device local timezone.
const localDateTimeToUtc = (date, minuteOfDay, timezone) => {
  const [year, month, day] = date.split('-').map(Number);
  const targetDate = new Date(Date.UTC(year, month - 1, day + Math.floor(minuteOfDay / 1440)));
  const targetLocalDate = targetDate.toISOString().slice(0, 10);
  const normalizedMinute = minuteOfDay % 1440;
  const hour = Math.floor(normalizedMinute / 60);
  const minute = normalizedMinute % 60;
  const desiredLocalTimestamp = Date.UTC(
    targetDate.getUTCFullYear(),
    targetDate.getUTCMonth(),
    targetDate.getUTCDate(),
    hour,
    minute
  );
  let candidate = new Date(desiredLocalTimestamp);

  for (let attempt = 0; attempt < 3; attempt += 1) {
    const local = getZonedParts(candidate, timezone);
    const [localYear, localMonth, localDay] = local.date.split('-').map(Number);
    const representedLocalTimestamp = Date.UTC(
      localYear,
      localMonth - 1,
      localDay,
      local.hour,
      local.minute,
      local.second
    );
    const adjustment = desiredLocalTimestamp - representedLocalTimestamp;

    if (adjustment === 0) return candidate;
    candidate = new Date(candidate.getTime() + adjustment);
  }

  const resolved = getZonedParts(candidate, timezone);
  if (resolved.date !== targetLocalDate || resolved.hour !== hour || resolved.minute !== minute) {
    return null;
  }

  return candidate;
};

const isBlockingBooking = (booking, now, changeoverMinutes = 0) => {
  const status = String(booking.status || '').toUpperCase();
  const paymentStatus = String(booking.payment_status || '').toUpperCase();

  if (['CANCELLED', 'CANCELED', 'EXPIRED', 'DELETED'].includes(status)) {
    return false;
  }

  if (status === 'CONFIRMED' || status === 'COMPLETED') {
    if (booking.occupied_until) return paymentStatus === 'COMPLETED' && new Date(booking.occupied_until) > now;
    const endTime = new Date(booking.end_time).getTime();
    return paymentStatus === 'COMPLETED' && Number.isFinite(endTime)
      && endTime + Number(changeoverMinutes) * 60000 > now.getTime();
  }

  if (status !== 'PENDING') return false;
  if (!booking.hold_expires_at) return false;

  const expiresAt = new Date(booking.hold_expires_at);
  return !Number.isNaN(expiresAt.getTime()) && expiresAt > now;
};

const getEffectiveOperatingHours = (scheduleException, operatingHours) => {
  if (scheduleException?.is_closed) return [];

  const hasExceptionHours = scheduleException && (
    scheduleException.open_time != null ||
    scheduleException.close_time != null
  );

  if (hasExceptionHours) {
    if (!scheduleException.open_time || !scheduleException.close_time) return [];
    return [{
      open_time: scheduleException.open_time,
      close_time: scheduleException.close_time,
    }];
  }

  return operatingHours;
};

const getAvailabilitySnapshotResult = ({ date, podId, durationId, snapshot, now }) => {
  if (!snapshot.settings) throw createServiceError('Booking settings have not been configured.', 503);
  if (!snapshot.pod || String(snapshot.pod.id) !== String(podId)) {
    throw createServiceError('Selected pod is not available.', 400);
  }
  if (snapshot.pod.status !== 'AVAILABLE') {
    throw createServiceError('Selected pod is not available.', 409);
  }
  const duration = snapshot.durations.find((item) => String(item.id) === String(durationId));
  if (!duration) throw createServiceError('Selected booking duration is not available.', 400);

  const { operatingHours: normalizedHours, slots } = calculateAvailableSlots({
    date,
    podId: snapshot.pod.id,
    duration,
    settings: snapshot.settings,
    operatingHours: snapshot.operatingHours,
    cleaningWindows: snapshot.cleaningWindows,
    scheduleException: snapshot.scheduleException,
    bookings: snapshot.bookings,
    pricingRules: snapshot.pricingRules,
    now,
  });

  return {
    date,
    podId: snapshot.pod.id,
    durationId: duration.id,
    durationMinutes: Number(duration.duration_minutes),
    timezone: snapshot.settings.timezone,
    operatingHours: normalizedHours,
    availabilityIntervalMinutes: Number(snapshot.settings.availability_interval_minutes),
    changeoverDurationMinutes: Number(snapshot.settings.changeover_duration_minutes),
    activeBookingDurations: snapshot.durations.map((item) => ({
      id: item.id,
      durationMinutes: Number(item.duration_minutes),
      displayLabel: item.display_label,
      sortOrder: Number(item.sort_order),
    })),
    slots,
  };
};

const validateRequestedSlot = ({ startDate, durationId, snapshot, now }) => {
  const localStart = getZonedParts(startDate, snapshot.settings.timezone);
  validateAvailabilityParameters({ date: localStart.date, podId: snapshot.pod.id, durationId });
  if (startDate <= now) throw createServiceError('Booking start time must be in the future.', 400);
  if (localStart.second !== 0 || startDate.getUTCMilliseconds() !== 0) {
    throw createServiceError('Booking start time must be on a configured interval.', 400);
  }

  const result = getAvailabilitySnapshotResult({
    date: localStart.date,
    podId: snapshot.pod.id,
    durationId,
    snapshot,
    now,
  });
  const slot = result.slots.find((item) => new Date(item.startTime).getTime() === startDate.getTime());
  if (!slot) throw createServiceError('This time slot is no longer available.', 409);
  const duration = snapshot.durations.find((item) => String(item.id) === String(durationId));
  return {
    endTime: slot.endTime,
    totalAmount: slot.price,
    pricingSegments: slot.pricingSegments,
    durationId: duration.id,
    durationLabel: duration.display_label,
    durationMinutes: Number(duration.duration_minutes),
  };
};

const { customerOptions } = require('./customerOptions');
const createBookingPriceValidator = ({ startDate, podId, durationId, repository, selectionKey }) => async ({
  executor,
  pod,
  settings,
  databaseNow,
}) => {
  if (!pod || String(pod.id) !== String(podId)) {
    throw createServiceError('Selected pod is not available.', 409);
  }
  if (!settings) throw createServiceError('Booking settings have not been configured.', 503);
  const localStart = getZonedParts(startDate, settings.timezone);
  const { weekday } = validateAvailabilityParameters({
    date: localStart.date,
    podId,
    durationId,
  });
  const snapshot = !executor && repository.getAvailabilitySnapshot
    ? await repository.getAvailabilitySnapshot({ podId, date:localStart.date, weekday })
    : await repository.getAvailabilityData({
    podId,
    date: localStart.date,
    weekday,
    executor,
  });
  if (selectionKey !== undefined && selectionKey !== customerOptions(snapshot,localStart.date).selectionKey) {
    throw createServiceError('Booking settings changed. Refresh and select your session again.', 409);
  }
  const result = validateRequestedSlot({
    startDate,
    durationId,
    snapshot: { ...snapshot, pod },
    now: new Date(snapshot.decision?.at || databaseNow),
  });
  if (snapshot.decision) result.configuration = {decision:snapshot.decision,rules:snapshot.rules};
  return result;
};

const calculateAvailableSlots = ({
  date,
  podId,
  duration,
  settings,
  operatingHours,
  cleaningWindows,
  scheduleException,
  bookings,
  pricingRules,
  now,
}) => {
  const timezone = settings.timezone;
  const interval = Number(settings.availability_interval_minutes);
  const changeover = Number(settings.changeover_duration_minutes);
  const durationMinutes = Number(duration.duration_minutes);

  if (!timezone || !Number.isInteger(interval) || interval <= 0) {
    throw createServiceError('Invalid booking availability configuration.', 500);
  }
  if (!Number.isInteger(changeover) || changeover < 0) {
    throw createServiceError('Invalid booking changeover configuration.', 500);
  }
  if (!Number.isInteger(durationMinutes) || durationMinutes <= 0) {
    throw createServiceError('Invalid booking duration configuration.', 500);
  }

  const effectiveHours = getEffectiveOperatingHours(
    scheduleException,
    operatingHours
  );
  const normalizedHours = effectiveHours.map((hours) => ({
    openTime: hours.open_time,
    closeTime: hours.close_time,
  }));
  const activeCleaningWindows = cleaningWindows.map((window) => ({
    start: timeToMinutes(window.start_time),
    end: timeToMinutes(window.end_time),
  }));
  const blockingBookings = bookings
    .filter((booking) => isBlockingBooking(booking, now, changeover))
    .map((booking) => ({
      start: new Date(booking.start_time),
      end: booking.occupied_until ? new Date(booking.occupied_until) : new Date(new Date(booking.end_time).getTime() + changeover * 60000),
    }));
  const slots = [];
  const seenStarts = new Set();

  for (const hours of effectiveHours) {
    const open = timeToMinutes(hours.open_time);
    const close = timeToMinutes(hours.close_time);
    if (open == null || close == null || open < 0 || close > 1440 || close <= open) {
      continue;
    }

    let candidateMinute = Math.ceil(open / interval) * interval;
    for (; candidateMinute < close; candidateMinute += interval) {
      const bookingEndMinute = candidateMinute + durationMinutes;
      const occupiedEndMinute = bookingEndMinute + changeover;

      // Bookings and their changeover must remain within this local day and
      // within one applicable operating-hours range.
      if (bookingEndMinute >= 1440 || occupiedEndMinute > close || occupiedEndMinute > 1440) continue;

      const startTime = localDateTimeToUtc(date, candidateMinute, timezone);
      const endTime = localDateTimeToUtc(date, bookingEndMinute, timezone);
      const occupiedEnd = localDateTimeToUtc(date, occupiedEndMinute, timezone);

      if (!startTime || !endTime || !occupiedEnd || startTime <= now) continue;
      if (seenStarts.has(startTime.getTime())) continue;

      const overlapsCleaning = activeCleaningWindows.some((window) =>
        intervalsOverlap(
          candidateMinute,
          occupiedEndMinute,
          window.start,
          window.end
        )
      );
      if (overlapsCleaning) continue;

      const overlapsBooking = blockingBookings.some((booking) =>
        intervalsOverlap(
          startTime.getTime(),
          occupiedEnd.getTime(),
          booking.start.getTime(),
          booking.end.getTime()
        )
      );
      if (overlapsBooking) continue;

      const pricing = calculateBookingPricing({
        startDate: startTime,
        durationMinutes,
        rules: pricingRules,
        timezone,
      });

      seenStarts.add(startTime.getTime());
      slots.push({
        startTime: startTime.toISOString(),
        endTime: endTime.toISOString(),
        price: pricing.totalAmount,
        currency: 'LKR',
        pricingSegments: pricing.segments,
      });
    }
  }

  return { operatingHours: normalizedHours, slots };
};

const getBookingAvailability = async (
  { date, podId, durationId },
  { repository = bookingRepository, now = new Date() } = {}
) => {
  const { weekday } = validateAvailabilityParameters({ date, podId, durationId });
  const snapshot = await repository.getAvailabilitySnapshot({
    date,
    podId,
    weekday,
  });

  const clock = snapshot.decision?.at ?? snapshot.settings?.server_now;
  const result = getAvailabilitySnapshotResult({ date, podId, durationId, snapshot, now: clock ? new Date(clock) : now });
  if (!clock) return result;
  const { serverNow, selectionKey } = customerOptions(snapshot,date);
  return { ...result, serverNow, selectionKey };
};

const getBookingDurations = async ({ repository = bookingRepository, date, podId } = {}) => {
  const durations = repository.getDatedDurations
    ? await repository.getDatedDurations(date, undefined, false, podId) : await repository.getBookingDurations();

  return formatDurations(durations);
};

const getCustomerOptions = async ({ date, podId, repository = bookingRepository }) => {
  const snapshot = await repository.getDatedDurations(date, undefined, true, podId);
  const options = customerOptions(snapshot,date);
  return { options, data: options.allowed ? formatDurations(snapshot.durations) : [] };
};

const formatDurations = durations => {
  return durations.map((duration) => ({
    id: duration.id,
    durationMinutes: Number(duration.duration_minutes),
    displayLabel: duration.display_label,
    sortOrder: Number(duration.sort_order),
  }));
};

// Create a temporary booking hold
const createBooking = async ({
  userId,
  bookingType,
  startTime,
  podId,
  durationId,
  selectionKey,
}, { repository = bookingRepository } = {}) => {
  // 1. Validate required fields
  if (!userId) {
    throw createServiceError('User ID is required.', 401);
  }

  if (bookingType !== 'SOLO') {
    throw createServiceError(
      'Only SOLO bookings are allowed here. Use POST /api/group-bookings for SHARED bookings.',
      400
    );
  }

  if (!startTime) {
    throw createServiceError(
      'Booking start time is required.',
      400
    );
  }

  if (!durationId) {
    throw createServiceError(
      'Booking duration is required.',
      400
    );
  }

  if (typeof podId !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(podId)) {
    throw createServiceError('A valid podId is required.', 400);
  }

  // 2. Validate timezone-qualified start time
  if (
    typeof startTime !== 'string' ||
    !/(?:Z|[+-]\d{2}:\d{2})$/i.test(startTime)
  ) {
    throw createServiceError(
      'Start time must include a timezone.',
      400
    );
  }

  validateAvailabilityParameters({
    date: startTime.slice(0, 10),
    podId,
    durationId,
  });

  const startDate = new Date(startTime);

  if (Number.isNaN(startDate.getTime())) {
    throw createServiceError(
      'Invalid booking date or time.',
      400
    );
  }

  const customerId = await repository.getCustomerProfileId(userId);

  if (!customerId) {
    throw createServiceError(
      'Customer profile not found.',
      404
    );
  }

  const booking = await repository.createBookingHold({
    customerId,
    podId,
    bookingType,
    startTime: startDate.toISOString(),
    validateAndPrice: createBookingPriceValidator({ startDate, podId, durationId, repository, selectionKey }),
  });

  return {
    booking,
    duration: {
      id: booking.durationId,
      label: booking.durationLabel,
      durationMinutes: booking.durationMinutes,
    },
    pricing: {
      totalAmount: Number(booking.total_amount),
      segments: booking.pricingSegments,
    },
  };
};

// Get booking details
const getBookingById = async (bookingId, userId, { repository = bookingRepository, paidCancellationRuntime } = {}) => {
  if (!bookingId) {
    throw createServiceError(
      'Booking ID is required.',
      400
    );
  }

  if (!userId) throw createServiceError('Authentication required.', 401);

  const customerId = await repository.getCustomerProfileId(userId);
  if (!customerId) throw createServiceError('Booking not found.', 404);

  const booking = await repository.findBookingById(bookingId, customerId);

  if (!booking) {
    throw createServiceError(
      'Booking not found.',
      404
    );
  }

  const paidCancellation = booking.is_organizer && booking.status === 'CONFIRMED' && booking.payment_status === 'COMPLETED'
    ? await getPaidCancellationPreview(bookingId, customerId, paidCancellationRuntime)
    : null;
  const paidRefund = booking.status === 'CANCELLED' && booking.payment_status === 'COMPLETED'
    ? await getPaidBookingRefund(bookingId, customerId, paidCancellationRuntime)
    : null;
  return { ...booking, paid_cancellation: paidCancellation, paid_refund: paidRefund };
};

const payWithWallet = async (bookingId, userId) => {
  if (!bookingId || !userId) throw createServiceError('Booking and user are required.', 400);
  try {
    return await bookingRepository.payBookingWithWallet({ bookingId, userId });
  } catch (error) {
    if (error.statusCode) throw error;
    if (error.message === 'Insufficient wallet balance.') throw createServiceError(error.message, 409);
    if (error.message === 'Booking hold has expired or is already paid.') throw createServiceError(error.message, 409);
    if (error.message === 'Booking not found.') throw createServiceError(error.message, 404);
    if (error.message === 'A PayHere payment is still being verified.') throw createServiceError(error.message, 409);
    throw error;
  }
};

const cancelBooking = async (bookingId, userId) => {
  if (!bookingId || !userId) throw createServiceError('Booking and user are required.', 400);
  const result = await bookingRepository.cancelBookingHold({ bookingId, userId });
  if (result.error) throw createServiceError(result.error, result.statusCode);
  return result;
};

const getMyBookings = (userId) => bookingRepository.findBookingsByUserId(userId);

// Release expired booking holds
const releaseExpiredBookingHolds = async () => {
  return await bookingRepository.expireBookingHolds();
};

const completeEndedBookings = async () => bookingRepository.completeEndedBookings();

module.exports = {
  calculateBookingPricing,
  getAvailabilitySnapshotResult,
  getEffectiveOperatingHours,
  isBlockingBooking,
  localDateTimeToUtc,
  timeToMinutes,
  getBookingDurations,
  getCustomerOptions,
  getBookingAvailability,
  createBooking,
  createBookingPriceValidator,
  getBookingById,
  payWithWallet,
  cancelBooking,
  getMyBookings,
  releaseExpiredBookingHolds,
  completeEndedBookings,
};
