import { validId } from '../../bookings/models/booking.js';

export const route = '/customer/booking/new';
export function plannerLink({ date, start, length }) {
  return route + '?' + new URLSearchParams({ date, start, ...(length ? { length } : {}) });
}

export const dayKey = (time, timeZone = 'Asia/Colombo') =>
  new Date(time).toLocaleDateString('sv-SE', { timeZone });

export function validDay(date, today) {
  return /^\d{4}-\d{2}-\d{2}$/.test(date) && date >= today &&
    Number.isFinite(Date.parse(date)) && dayKey(date, 'UTC') === date;
}

const toMinute = text => Number(text.slice(0,2)) * 60 + Number(text.slice(3,5));
export function clock(minute) {
  const hours = Math.floor(minute / 60);
  return (hours % 12 || 12) + ':' + String(minute % 60).padStart(2,'0') + (hours % 24 < 12 ? ' AM' : ' PM');
}

// Match bookingTimeOptions.js. Missing starts in the operating window are
// unavailable, never infer a cause or manufacture a price for them.
export function indexAvailability(responses, date, podId, durations) {
  const { timezone, operatingHours, availabilityIntervalMinutes: step, changeoverDurationMinutes: buffer } = responses[0];
  if (!timezone || !Number.isInteger(step) || step <= 0 || !Number.isInteger(buffer) || buffer < 0) throw Error('Invalid schedule');
  const local = new Intl.DateTimeFormat('en-GB', { timeZone: timezone, hour: '2-digit', minute: '2-digit' });
  const times = new Map();
  for (const { openTime, closeTime } of operatingHours) {
    for (let i = Math.ceil(toMinute(openTime) / step) * step; i < Math.min(1440,toMinute(closeTime)); i += step) times.set(i, []);
  }
  responses.forEach((data,i) => {
    const duration = durations[i];
    if (data.date !== date || data.podId !== podId || data.durationId !== duration.id ||
      data.durationMinutes !== duration.durationMinutes || data.timezone !== timezone ||
      data.changeoverDurationMinutes !== buffer || data.availabilityIntervalMinutes !== step) throw Error('Inconsistent schedule');
    for (const slot of data.slots) {
      const start = Date.parse(slot.startTime);
      const length = data.durationMinutes;
      if (Date.parse(slot.endTime) - start !== length * 60000 || dayKey(start,timezone) !== date ||
        slot.currency !== 'LKR' || !Number.isFinite(slot.price) || slot.price < 0) continue;
      const minute = toMinute(local.format(start));
      const options = times.get(minute);
      if (options && !options.some(x => x.length === length)) {
        options.push({ ...slot, selectionKey:data.selectionKey, minute, start, length, podId, durationId: duration.id });
      }
    }
  });
  return { times: [...times].sort(([a],[b]) => a-b), timezone, operatingHours, buffer };
}

export function remaining(booking, elapsed) {
  if (booking?.booking_type !== 'SOLO' || booking.status !== 'PENDING' || booking.payment_status !== 'PENDING'
    || !validId(booking.id) || booking.is_organizer === false) return 0;
  const ms = Date.parse(booking.hold_expires_at) - Date.parse(booking.server_now) - elapsed;
  return ms > 0 ? Math.ceil(ms / 1000) : 0;
}

export function reservationBody(slot, now) {
  if (!slot || !(slot.start > now) || !validId(slot.podId) || !validId(slot.durationId)) throw Error('Invalid session');
  const { startTime, podId, durationId } = slot;
  return { startTime, podId, durationId, ...(slot.selectionKey && { selectionKey:slot.selectionKey }), bookingType: 'SOLO' };
}
