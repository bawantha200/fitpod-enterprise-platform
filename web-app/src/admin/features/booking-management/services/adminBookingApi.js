import { bookingDateRange } from '../models/bookingQueries.js';
import { formatDay } from '../models/bookingDates.js';

function unwrap(response) {
  if (response?.success !== true || response.data == null) throw new Error('Invalid booking response');
  return response.data;
}

export function createAdminBookingApi(request) {
  async function get(suffix, params, signal) {
    return unwrap((await request({ path: '/bookings' + suffix, params, signal })).data);
  }

  return {
    async summary(_, signal) {
      const result = await get('/summary', undefined, signal);
      return Object.fromEntries(['total', 'upcoming', 'completed', 'pending', 'cancelled', 'expired']
        .map(key => [key, result[key + 'Bookings']]));
    },
    reservations: (params, signal) => get('', params, signal),
    details: ({ id }, signal) => get('/' + encodeURIComponent(id), undefined, signal),
    calendar: (params, signal) => get('/calendar', params, signal),
    preview: (params, signal) => get('/export/preview', params, signal),
    async pods(_, signal) {
      const response = await fetch('/api/pods', { signal, credentials: 'omit', cache: 'no-store' });
      if (!response.ok) throw new Error('Pod catalog unavailable');
      return unwrap(await response.json()).map(({ id, name }) => ({ id, name }));
    },
    async download(params, signal) {
      const response = await request({ path: '/bookings/export.csv', params, signal, responseType: 'blob' });
      if (!(response.data instanceof Blob) || !/^text\/csv(?:;|$)/i.test(response.data.type)) {
        throw new Error('Invalid booking export');
      }
      const header = response.headers?.get?.('content-disposition') ?? response.headers?.['content-disposition'];
      const filename = /^attachment;\s*filename="([a-z0-9-]+\.csv)"$/i.exec(header ?? '')?.[1];
      return { blob: response.data, filename: filename ?? `fitpod-bookings-${params.from}-to-${params.to}.csv` };
    },
  };
}

export function reservationQuery(filters, sort, page, pageSize, now) {
  const range = bookingDateRange(filters, now);
  if (range.error) return { error: range.error };
  const q = filters.search.trim();
  if (q.length > 200) return { error: 'Search must be at most 200 characters.' };
  const params = { sort: sort.field, direction: sort.direction, page, pageSize };
  if (q) params.q = q;
  if (range.start) Object.assign(params, { dateType: filters.dateType, from: range.start, to: range.end });
  for (const key of ['status', 'bookingType', 'paymentStatus', 'paymentMethod', 'paymentOutcome']) {
    if (filters[key] !== 'all') params[key] = filters[key];
  }
  return { params };
}

export function calendarDays(calendar) {
  if (!calendar) return [];
  return calendar.days.map(day => {
    const slots = new Map();
    for (const group of day.availableSlots) {
      for (const { startTime, endTime } of group.slots) {
        const entry = slots.get(startTime) ?? { id: 'slot-' + startTime, kind: 'available', start: startTime, durations: [] };
        entry.durations.push({ minutes: group.durationMinutes, end: endTime });
        slots.set(startTime, entry);
      }
    }
    const blocks = (items, kind) => items.map((item, index) => ({
      id: `${kind}-${index}`, kind, start: item.startTime, end: item.endTime, label: item.description,
    }));
    const events = day.events.filter(event => event.status !== 'CANCELLED');
    const intervals = [
      ...events.map(event => ({
        id: event.id, booking: event, start: event.sessionStart, end: event.sessionEnd,
        kind: event.effectiveState === 'ACTIVE_HOLD' ? 'hold' : event.status === 'COMPLETED' ? 'completed'
          : event.status === 'CONFIRMED' ? (event.bookingType === 'SHARED' ? 'group' : 'individual') : 'pending',
        label: event.effectiveState === 'ELAPSED_HOLD' ? 'Elapsed hold' : event.effectiveState === 'PENDING_WITHOUT_HOLD' ? 'Pending without a hold' : undefined,
      })),
      ...blocks(day.cleaningWindows, 'cleaning'), ...blocks(day.changeoverBuffers, 'buffer'),
      ...blocks(day.unavailableIntervals, 'unavailable'),
    ].sort((a, b) => Date.parse(a.start) - Date.parse(b.start));
    return { ...day, events, label: formatDay(day.date), bookingCount: events.length, intervals,
      slots: [...slots.values()].sort((a, b) => Date.parse(a.start) - Date.parse(b.start)) };
  });
}
