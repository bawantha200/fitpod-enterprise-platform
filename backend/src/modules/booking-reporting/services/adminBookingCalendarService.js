const { createAdminBookingRepository } = require('../repositories/adminBookingRepository');
const {
  getAvailabilitySnapshotResult, getEffectiveOperatingHours, isBlockingBooking,
  localDateTimeToUtc, timeToMinutes,
} = require('../../booking/index');

const TIMEZONE = 'Asia/Colombo';
const MINUTE_MS = 60_000;
const FIRST_CALENDAR_DATE = '0100-01-01';
const LAST_CALENDAR_DATE = '9999-12-31';

class AdminCalendarError extends Error {
  constructor(message, statusCode) {
    super(message);
    this.statusCode = statusCode;
  }
}

function getAdminCalendarRange(date, view) {
  const start = new Date(date + 'T00:00:00Z');
  if (!Number.isFinite(start.getTime()) || start.toISOString().split('T')[0] !== date
    || date < FIRST_CALENDAR_DATE || date > LAST_CALENDAR_DATE) {
    throw new AdminCalendarError('date must be a valid YYYY-MM-DD date in years 0100–9999.', 400);
  }

  if (view === 'week') start.setUTCDate(start.getUTCDate() - ((start.getUTCDay() + 6) % 7));
  const end = new Date(start);
  if (view === 'week') end.setUTCDate(end.getUTCDate() + 6);
  const startDate = start.toISOString().split('T')[0];
  // The query and 24:00 schedule boundaries use midnight after the final local day.
  const nextDay = new Date(end);
  nextDay.setUTCDate(nextDay.getUTCDate() + 1);
  if (startDate < FIRST_CALENDAR_DATE || nextDay.getUTCFullYear() > 9999) {
    throw new AdminCalendarError('The calendar range and its following midnight must fall within years 0100–9999.', 400);
  }
  return { startDate, endDate: end.toISOString().split('T')[0] };
}

function effectiveReservationState(booking, now) {
  if (booking.status !== 'PENDING') return booking.status;
  if (!booking.hold_expires_at) return 'PENDING_WITHOUT_HOLD';
  return isBlockingBooking(booking, now) ? 'ACTIVE_HOLD' : 'ELAPSED_HOLD';
}

function intervalWithin(start, end, limitStart, limitEnd) {
  const clippedStart = Math.max(start, limitStart);
  const clippedEnd = Math.min(end, limitEnd);
  return clippedStart < clippedEnd ? { start: clippedStart, end: clippedEnd } : null;
}

function presentInterval({ start, end }) {
  return { startTime: new Date(start).toISOString(), endTime: new Date(end).toISOString() };
}

// The union is for the calendar display. Bookable slots come exclusively from bookingService.
function mergeUnavailable(intervals, hours) {
  const clipped = hours.flatMap(({ start, end }) => intervals
    .map((interval) => intervalWithin(interval.start, interval.end, start, end)).filter(Boolean));
  const merged = [];
  for (const interval of clipped.sort((a, b) => a.start - b.start)) {
    const previous = merged.at(-1);
    if (previous && previous.end >= interval.start) previous.end = Math.max(previous.end, interval.end);
    else merged.push(interval);
  }
  return merged.map(presentInterval);
}

function scheduleOverlays(day, snapshot, operatingHours, now) {
  const { settings, bookings } = snapshot;
  const dayStart = Date.parse(day.start);
  const dayEnd = Date.parse(day.end);
  const changeover = Number(settings.changeover_duration_minutes);
  const events = [];
  const changeoverBuffers = [];
  const bookingsForAvailability = [];
  const workingInterval = (start, end) => ({
    start: localDateTimeToUtc(day.date, timeToMinutes(start), TIMEZONE)?.getTime(),
    end: localDateTimeToUtc(day.date, timeToMinutes(end), TIMEZONE)?.getTime(),
  });
  // Scheduled times use minute precision in the slot engine. Raw configured times remain in the response.
  const unavailable = day.cleaningWindows.map(({ start_time, end_time }) => workingInterval(start_time, end_time));

  for (const booking of bookings) {
    const includedByEngine = booking.availabilityDays.includes(day.date);
    if (includedByEngine) bookingsForAvailability.push(booking);

    const start = Date.parse(booking.start_time);
    const end = Date.parse(booking.end_time);
    const occupiedEnd = booking.occupied_until ? Date.parse(booking.occupied_until)
      : snapshot.versioned ? end : end + changeover * MINUTE_MS;
    const blocksAvailability = includedByEngine && isBlockingBooking(booking, now, changeover)
      && start < dayEnd && occupiedEnd > dayStart;
    if (booking.eventDays.includes(day.date)) {
      events.push({
        id: booking.id,
        bookingType: booking.booking_type,
        status: booking.status,
        paymentStatus: booking.payment_status,
        sessionStart: booking.start_time,
        sessionEnd: booking.end_time,
        customerName: booking.customerName,
        participantCount: booking.participantCount,
        holdExpiresAt: booking.hold_expires_at,
        effectiveState: effectiveReservationState(booking, now),
        blocksAvailability,
      });
    }

    if (blocksAvailability) {
      unavailable.push({ start, end: occupiedEnd });
    }
    if (blocksAvailability || (booking.occupied_until && booking.payment_status === 'COMPLETED' &&
        ['CONFIRMED','COMPLETED'].includes(booking.status))) {
      const buffer = intervalWithin(end, occupiedEnd, dayStart, dayEnd);
      if (buffer) changeoverBuffers.push({ bookingId: booking.id, ...presentInterval(buffer) });
    }
  }

  return {
    bookingsForAvailability,
    events,
    changeoverBuffers,
    unavailableIntervals: mergeUnavailable(unavailable, operatingHours.map(({ openTime, closeTime }) =>
      workingInterval(openTime, closeTime))),
  };
}

function projectDay(day, snapshot, now) {
  if (day.schedule) {
    const effective = day.schedule.unknown
      ? { operatingHours:[], cleaningWindows:[], scheduleException:null, durations:[], bookable:false }
      : day.schedule;
    day = { ...day, ...effective };
    snapshot = { ...snapshot, versioned:true, durations:effective.durations, settings:effective.settings || snapshot.settings };
  }
  const operatingHours = getEffectiveOperatingHours(day.scheduleException, day.operatingHours)
    .map(({ open_time, close_time }) => ({ openTime: open_time, closeTime: close_time }));
  const operationallyAvailable = snapshot.pod.status === 'AVAILABLE';
  const { bookingsForAvailability, ...overlays } = scheduleOverlays(day, snapshot, operatingHours, now);
  const slotSnapshot = {
    ...snapshot,
    operatingHours: day.operatingHours,
    cleaningWindows: day.cleaningWindows,
    scheduleException: day.scheduleException,
    bookings: bookingsForAvailability,
  };

  return {
    date: day.date,
    operatingHours,
    scheduleException: day.scheduleException ? {
      id: day.scheduleException.id,
      isClosed: day.scheduleException.is_closed,
      openTime: day.scheduleException.open_time,
      closeTime: day.scheduleException.close_time,
      reason: day.scheduleException.reason,
    } : null,
    operationallyAvailable,
    cleaningWindows: day.cleaningWindows.map(({ id, description, startTime, endTime }) => ({
      id, description, startTime, endTime,
    })),
    ...overlays,
    availableSlots: snapshot.durations.map(({ id, duration_minutes }) => {
      const durationMinutes = Number(duration_minutes);
      const slots = operationallyAvailable && day.bookable !== false ? getAvailabilitySnapshotResult({
        date: day.date, podId: snapshot.pod.id, durationId: id, snapshot: slotSnapshot, now,
      }).slots : [];
      return {
        durationId: id,
        durationMinutes,
        slots: slots.map(({ startTime, endTime }) => ({ durationId: id, durationMinutes, startTime, endTime })),
      };
    }),
  };
}

function createAdminBookingCalendarService(repository = createAdminBookingRepository()) {
  return async function getCalendar({ podId, date, view = 'day' }) {
    const { startDate, endDate } = getAdminCalendarRange(date, view);
    const snapshot = await repository.getCalendarSnapshot({ podId, startDate, endDate, timezone: TIMEZONE });
    if (!snapshot) return null;

    if (snapshot.settings?.timezone !== TIMEZONE) {
      throw new AdminCalendarError('Colombo booking availability settings are unavailable.', 503);
    }
    const { settings, asOf, pod, durations } = snapshot;
    const now = new Date(asOf);

    return {
      pod: { id: pod.id, name: pod.name, location: pod.location, status: pod.status, capacity: pod.capacity },
      view,
      date,
      startDate,
      endDate,
      timezone: TIMEZONE,
      asOf,
      settings: {
        availabilityIntervalMinutes: Number(settings.availability_interval_minutes),
        changeoverDurationMinutes: Number(settings.changeover_duration_minutes),
        holdDurationMinutes: Number(settings.hold_duration_minutes),
        groupBookingExpiryMinutes: Number(settings.group_booking_expiry_minutes),
      },
      durations: durations.map(({ id, duration_minutes, display_label, sort_order }) => ({
        id, durationMinutes: Number(duration_minutes), displayLabel: display_label, sortOrder: Number(sort_order),
      })),
      days: snapshot.days.map((day) => projectDay(day, snapshot, now)),
    };
  };
}

module.exports = { createAdminBookingCalendarService, getAdminCalendarRange, AdminCalendarError };
