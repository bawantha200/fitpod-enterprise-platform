import { MINUTE, addDays, formatDay, localTimestamp, startOfWeek, timestamp } from './bookingDates.js';
import { schedulingSettings } from './bookingModel.js';

export const calendarStatuses = {
  individual: { label: 'Confirmed Individual', color: 'border-adm-lime/40 bg-adm-lime/10 text-adm-lime' },
  group: { label: 'Confirmed Group', color: 'border-sky-400/40 bg-sky-400/10 text-sky-300' },
  completed: { label: 'Completed', color: 'border-adm-green/40 bg-adm-green-bg text-adm-green' },
  cleaning: { label: 'Cleaning buffer', color: 'border-violet-400/40 bg-violet-400/10 text-violet-300' },
  hold: { label: 'Active hold', color: 'border-adm-orange/40 bg-adm-amber-bg text-adm-orange' },
  maintenance: { label: 'Maintenance', color: 'border-adm-red/40 bg-adm-red-bg text-adm-red' },
  available: { label: 'Available', color: 'border-adm-green/40 bg-adm-green/5 text-adm-green' },
  unavailable: { label: 'Past / unavailable', color: 'border-adm-line bg-adm-chip text-adm-muted' },
  confirmed: { label: 'Confirmed', color: 'border-adm-lime/40 bg-adm-lime/10 text-adm-lime' },
};

function scheduledKind(booking, now) {
  if (booking.status === 'COMPLETED') return 'completed';
  if (booking.status === 'PENDING' && timestamp(booking.holdExpiresAt) > now) return 'hold';
  if (booking.status === 'CONFIRMED') {
    if (booking.bookingType === 'SOLO') return 'individual';
    if (booking.bookingType === 'SHARED') return 'group';
    return 'confirmed';
  }
  return null;
}

export function buildDaySchedule(date, { bookings, maintenance, settings = schedulingSettings }, now) {
  const opening = localTimestamp(date, settings.openingTime);
  const closing = localTimestamp(date, settings.closingTime);
  const buffer = settings.cleaningMinutes * MINUTE;
  const events = [];
  const bookingIds = new Set();

  function addEvent(event) {
    const start = Math.max(opening, event.start);
    const end = Math.min(closing, event.end);
    if (start >= end || !Number.isFinite(start) || !Number.isFinite(end)) return false;
    events.push({ ...event, start, end });
    return true;
  }

  for (const booking of bookings) {
    const kind = scheduledKind(booking, now);
    const start = timestamp(booking.sessionStart);
    const end = timestamp(booking.sessionEnd);
    if (!kind || !(start < end)) continue;
    if (addEvent({ id: booking.id, booking, kind, start, end })) bookingIds.add(booking.id);
    if (buffer > 0) addEvent({ id: booking.id + '-cleaning', kind: 'cleaning', start: end, end: end + buffer });
  }
  for (const period of maintenance) {
    addEvent({ ...period, kind: 'maintenance', start: timestamp(period.start), end: timestamp(period.end) });
  }

  const intervals = [];
  function addGap(start, end) {
    if (start >= end) return;
    const future = Math.max(start, Math.min(end, Math.ceil(now / MINUTE) * MINUTE));
    if (start < future) {
      intervals.push({ id: 'past-' + start, start, end: future, kind: 'unavailable', label: 'Past' });
    }
    if (future < end) {
      const durations = settings.durations.filter((minutes) => (minutes * MINUTE) + buffer <= end - future);
      intervals.push({
        id: 'gap-' + future, start: future, end, durations, kind: durations.length ? 'available' : 'unavailable',
        label: durations.length ? null : 'Too short for a session',
      });
    }
  }

  let cursor = opening;
  for (const event of events.sort((first, second) => first.start - second.start)) {
    addGap(cursor, event.start);
    intervals.push(event);
    cursor = Math.max(cursor, event.end);
  }
  addGap(cursor, closing);
  return { date, label: formatDay(date), bookingCount: bookingIds.size, intervals };
}

export function buildCalendar(date, view, source, now) {
  const first = view === 'week' ? startOfWeek(date) : date;
  return Array.from({ length: view === 'week' ? 7 : 1 }, (_, index) =>
    buildDaySchedule(addDays(first, index), source, now));
}
