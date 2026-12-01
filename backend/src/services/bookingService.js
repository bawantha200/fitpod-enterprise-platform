const bookingRepository = require('../repositories/bookingRepository');

// Create an error with an HTTP status code
const createServiceError = (message, statusCode = 400) => {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
};

// Get date/time parts in a specific timezone
const getZonedParts = (date, timezone) => {
  const formatter = new Intl.DateTimeFormat('en-GB', {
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

// Check operating hours and cleaning windows
const validateOperatingSchedule = async ({
  startDate,
  endDate,
  settings,
}) => {
  const timezone = settings.timezone;

  const start = getZonedParts(startDate, timezone);
  const end = getZonedParts(endDate, timezone);

  // Current operating schedule does not support
  // bookings crossing midnight.
  if (start.date !== end.date) {
    throw createServiceError(
      'Booking must finish before the daily closing time.',
      400
    );
  }

  const weekday = start.weekday;

  // Get schedule exception first
  const exception =
    await bookingRepository.getScheduleException(start.date);

  if (exception?.is_closed) {
    throw createServiceError(
      'The gym is closed on this date.',
      409
    );
  }

  let operatingHours;

  // Use exception hours when configured
  if (
    exception &&
    exception.open_time &&
    exception.close_time
  ) {
    operatingHours = [
      {
        open_time: exception.open_time,
        close_time: exception.close_time,
      },
    ];
  } else {
    operatingHours =
      await bookingRepository.getOperatingHours(weekday);
  }

  if (!operatingHours.length) {
    throw createServiceError(
      'The gym is closed on this day.',
      409
    );
  }

  const bookingStart =
    start.hour * 60 + start.minute;

  const bookingEnd =
    end.hour * 60 + end.minute;

  const insideOperatingHours = operatingHours.some((hours) => {
    const open = timeToMinutes(hours.open_time);
    const close = timeToMinutes(hours.close_time);

    return bookingStart >= open && bookingEnd <= close;
  });

  if (!insideOperatingHours) {
    throw createServiceError(
      'Selected booking time is outside operating hours.',
      409
    );
  }

  // Check cleaning windows
  const cleaningWindows =
    await bookingRepository.getCleaningWindows(weekday);

  const cleaningConflict = cleaningWindows.some((window) => {
    const cleaningStart = timeToMinutes(window.start_time);
    const cleaningEnd = timeToMinutes(window.end_time);

    return intervalsOverlap(
      bookingStart,
      bookingEnd,
      cleaningStart,
      cleaningEnd
    );
  });

  if (cleaningConflict) {
    throw createServiceError(
      'Selected booking time overlaps with a cleaning period.',
      409
    );
  }
};

// Check whether a pricing rule applies at a particular time
const getApplicablePricingRule = (rules, date, timezone) => {
  const local = getZonedParts(date, timezone);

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

  // Process booking one minute at a time.
  // Adjacent minutes with the same rule are grouped.
  for (let minute = 0; minute < durationMinutes; minute++) {
    const currentTime = new Date(
      startDate.getTime() + minute * 60 * 1000
    );

    const rule = getApplicablePricingRule(
      rules,
      currentTime,
      timezone
    );

    if (!rule) {
      throw createServiceError(
        'Booking price has not been configured for the selected time.',
        503
      );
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

  const totalAmount = Number(
    segments
      .reduce((total, segment) => total + segment.amount, 0)
      .toFixed(2)
  );

  return {
    totalAmount,
    segments: segments.map((segment) => ({
      ...segment,
      amount: Number(segment.amount.toFixed(2)),
    })),
  };
};

// Create a temporary booking hold
const createBooking = async ({
  userId,
  bookingType,
  startTime,
  durationId,
}) => {
  // 1. Validate required fields
  if (!userId) {
    throw createServiceError('User ID is required.', 401);
  }

  if (!['SOLO', 'SHARED'].includes(bookingType)) {
    throw createServiceError('Invalid booking type.', 400);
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

  const startDate = new Date(startTime);

  if (Number.isNaN(startDate.getTime())) {
    throw createServiceError(
      'Invalid booking date or time.',
      400
    );
  }

  if (startDate <= new Date()) {
    throw createServiceError(
      'Booking start time must be in the future.',
      400
    );
  }

  // 3. Get database booking settings
  const settings =
    await bookingRepository.getBookingSettings();

  if (!settings) {
    throw createServiceError(
      'Booking settings have not been configured.',
      503
    );
  }

  const interval = Number(
    settings.availability_interval_minutes
  );

  if (!Number.isInteger(interval) || interval <= 0) {
    throw createServiceError(
      'Invalid booking availability configuration.',
      500
    );
  }

  // 4. Validate booking start interval
  const localStart = getZonedParts(
    startDate,
    settings.timezone
  );

  if (
    localStart.second !== 0 ||
    localStart.minute % interval !== 0
  ) {
    throw createServiceError(
      `Booking start time must follow ${interval}-minute intervals.`,
      400
    );
  }

  // 5. Get active durations from database
  const durations =
    await bookingRepository.getBookingDurations();

  const selectedDuration = durations.find(
    (duration) => String(duration.id) === String(durationId)
  );

  if (!selectedDuration) {
    throw createServiceError(
      'Selected booking duration is not available.',
      400
    );
  }

  const durationMinutes = Number(
    selectedDuration.duration_minutes
  );

  if (
    !Number.isInteger(durationMinutes) ||
    durationMinutes <= 0
  ) {
    throw createServiceError(
      'Invalid booking duration configuration.',
      500
    );
  }

  // Changeover time is included in the selected duration.
  const endDate = new Date(
    startDate.getTime() + durationMinutes * 60 * 1000
  );

  const normalizedStartTime = startDate.toISOString();
  const normalizedEndTime = endDate.toISOString();

  // 6. Validate operating hours and cleaning windows
  await validateOperatingSchedule({
    startDate,
    endDate,
    settings,
  });

  // 7. Find customer profile
  const customerId =
    await bookingRepository.getCustomerProfileId(userId);

  if (!customerId) {
    throw createServiceError(
      'Customer profile not found.',
      404
    );
  }

  // 8. Find active gym pod
  const pod = await bookingRepository.getActivePod();

  if (!pod) {
    throw createServiceError(
      'No gym pod is currently available.',
      409
    );
  }

  // 9. Get all active pricing rules
  const pricingRules =
    await bookingRepository.getActivePricingRules();

  if (!pricingRules.length) {
    throw createServiceError(
      'Booking prices have not been configured.',
      503
    );
  }

  // 10. Calculate pricing across all pricing periods
  const pricing = calculateBookingPricing({
    startDate,
    durationMinutes,
    rules: pricingRules,
    timezone: settings.timezone,
  });

  // 11. Create temporary booking hold
  let booking;

  try {
    booking = await bookingRepository.createBookingHold({
      customerId,
      podId: pod.id,
      bookingType,
      startTime: normalizedStartTime,
      endTime: normalizedEndTime,
      totalAmount: pricing.totalAmount,
      pricingSegments: pricing.segments,
    });
  } catch (error) {
    if (error.statusCode) {
      throw error;
    }

    if (
      error.message ===
      'This time slot is no longer available.'
    ) {
      throw createServiceError(error.message, 409);
    }

    if (error.message === 'Pod is not available.') {
      throw createServiceError(error.message, 409);
    }

    throw error;
  }

  return {
    booking,
    duration: {
      id: selectedDuration.id,
      label: selectedDuration.display_label,
      durationMinutes,
    },
    pricing: {
      totalAmount: pricing.totalAmount,
      segments: pricing.segments,
    },
  };
};

// Get booking details
const getBookingById = async (bookingId) => {
  if (!bookingId) {
    throw createServiceError(
      'Booking ID is required.',
      400
    );
  }

  const booking =
    await bookingRepository.findBookingById(bookingId);

  if (!booking) {
    throw createServiceError(
      'Booking not found.',
      404
    );
  }

  return booking;
};

// Release expired booking holds
const releaseExpiredBookingHolds = async () => {
  return await bookingRepository.expireBookingHolds();
};

module.exports = {
  createBooking,
  getBookingById,
  releaseExpiredBookingHolds,
};
