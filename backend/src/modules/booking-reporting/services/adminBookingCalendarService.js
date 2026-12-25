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
    const cancelled = booking.status === 'CANCELLED';
    const includedByEngine = !cancelled && booking.availabilityDays.includes(day.date);
    if (includedByEngine) bookingsForAvailability.push(booking);

    const start = Date.parse(booking.start_time);
    const end = Date.parse(booking.end_time);
    const occupiedEnd = booking.occupied_until ? Date.parse(booking.occupied_until)
      : snapshot.versioned ? end : end + changeover * MINUTE_MS;
    const blocksAvailability = includedByEngine && isBlockingBooking(booking, now, changeover)
      && start < dayEnd && occupiedEnd > dayStart;
    if (booking.eventDays.includes(day.date) && (!cancelled || dayEnd <= now.getTime())) {
      const hasOccupancy = Boolean(booking.occupied_until) || (!snapshot.versioned && blocksAvailability);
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
        occupiedUntil: hasOccupancy ? new Date(occupiedEnd).toISOString() : null,
        cleaningBufferMinutes: hasOccupancy ? Math.max(0, occupiedEnd - end) / MINUTE_MS : null,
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

function gaps({ start, end }, intervals) {
  const covered = intervals.map(interval => intervalWithin(interval.start, interval.end, start, end)).filter(Boolean);
  let cursor = start;
  const result = [];
  for (const interval of covered.sort((a, b) => a.start - b.start)) {
    if (interval.start > cursor) result.push({ start: cursor, end: interval.start });
    cursor = Math.max(cursor, interval.end);
  }
  if (cursor < end) result.push({ start: cursor, end });
  return result;
}

function projectTimetable(day, result, snapshot, now) {
  const bounds = { start: Date.parse(day.start), end: Date.parse(day.end) };
  const clock = time => localDateTimeToUtc(day.date, timeToMinutes(time), TIMEZONE)?.getTime();
  const hours = result.operatingHours.map(({ openTime, closeTime }) => ({
    start: clock(openTime), end: clock(closeTime),
  })).filter(({ start, end }) => start < end);
  const periods = [];
  const span = ({ startTime, endTime }) => ({ start: Date.parse(startTime), end: Date.parse(endTime) });
  const minutes = intervals => intervals.reduce((total, { start, end }) => total + (end - start) / MINUTE_MS, 0);
  const add = (kind, interval, metadata) => {
    const clipped = intervalWithin(interval.start, interval.end, bounds.start, bounds.end);
    if (clipped) periods.push({ kind, ...clipped, ...metadata });
  };

  for (const event of result.events) {
    const kind = { ACTIVE_HOLD: 'hold', CONFIRMED: event.bookingType === 'SHARED' ? 'group' : 'individual',
      COMPLETED: 'completed', CANCELLED: 'cancelled' }[event.effectiveState];
    if (kind) add(kind, span({ startTime: event.sessionStart, endTime: event.sessionEnd }), { bookingId: event.id });
  }
  for (const buffer of result.changeoverBuffers) add('buffer', span(buffer));
  const cleaning = result.cleaningWindows.flatMap(window => hours.map(hour => {
    const interval = span(window);
    return intervalWithin(interval.start, interval.end, hour.start, hour.end);
  }).filter(Boolean));
  for (const interval of cleaning) add('cleaning', interval);

  // Union the session spans returned by the slot engine for all configured durations.
  // Overlapping candidate start times must not inflate the available time.
  const available = [];
  const slots = result.availableSlots.flatMap(group => group.slots.map(span)).sort((a, b) => a.start - b.start);
  for (const slot of slots) {
    const last = available.at(-1);
    if (last && slot.start <= last.end) last.end = Math.max(last.end, slot.end);
    else available.push(slot);
  }
  for (const interval of available) add('available', interval);

  const covered = periods.filter(({ kind }) => kind !== 'cancelled');
  for (const hour of hours) {
    for (const gap of gaps(hour, covered)) {
      const pastEnd = Math.min(gap.end, now.getTime());
      add('past', { start: gap.start, end: pastEnd });
      add(result.operationallyAvailable ? 'unavailable' : 'blocked', { start: Math.max(gap.start, pastEnd), end: gap.end });
    }
  }
  for (const gap of gaps(bounds, hours)) add(day.schedule?.unknown ? 'unknown' : 'closed', gap);

  return {
    confirmedCount: result.events.filter(event => event.status === 'CONFIRMED').length,
    activeHoldCount: result.events.filter(event => event.effectiveState === 'ACTIVE_HOLD').length,
    availableMinutes: day.schedule?.unknown ? null : minutes(available),
    scheduledCleaningMinutes: day.schedule?.unknown ? null : minutes(mergeUnavailable(cleaning, hours).map(span)),
    configuredBufferMinutes: day.schedule?.unknown ? null : Number(snapshot.settings.changeover_duration_minutes),
    periods: periods.sort((a, b) => a.start - b.start || a.end - b.end)
      .map(({ start, end, ...metadata }) => ({ ...metadata, ...presentInterval({ start, end }) })),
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

  const result = {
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
  return {
    ...result,
    timetable: projectTimetable(day, result, snapshot, now),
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
