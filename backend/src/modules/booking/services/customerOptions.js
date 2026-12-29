'use strict';

const { createHash } = require('node:crypto');
const { day } = require('./bookingConfigurationResolver');

function customerOptions(snapshot, requested) {
  const { decision, rules, settings, durations } = snapshot;
  const serverNow = new Date(decision?.at ?? settings.server_now).toISOString();
  const today = new Date(Date.parse(serverNow) + 330 * 60000).toISOString().slice(0, 10);
  const date = requested === undefined ? today : requested;
  try { day(date); } catch {
    throw Object.assign(new Error('Invalid workout date.'), { statusCode: 400 });
  }
  const maxAdvanceBookingDays = rules ? rules.maxAdvanceBookingDays : null;
  const lastDate = maxAdvanceBookingDays === null ? null :
    new Date(Date.parse(today) + maxAdvanceBookingDays * 86400000).toISOString().slice(0, 10);
  const allowed = date >= today && (lastDate === null || date <= lastDate);
  const availabilityIntervalMinutes = Number(settings.availability_interval_minutes);
  // Equality precondition only. The booking transaction always resolves and validates again.
  const selectionKey = createHash('sha256').update(JSON.stringify([
    date, today, decision?.version, availabilityIntervalMinutes, settings.changeover_duration_minutes,
    settings.hold_duration_minutes, durations.map(d => [d.id, Number(d.duration_minutes)]).sort(),
    ...(decision?.scoped && decision.podId ? [decision.podId] : []),
  ])).digest('hex');
  return { date, today, serverNow, lastDate, maxAdvanceBookingDays, allowed, availabilityIntervalMinutes, selectionKey };
}

// Raw booking rows are also used internally for settlement and replay.
// Preserve public timestamps and cancellation previews at the HTTP boundary.
function customerBooking(data) {
  if (!data || typeof data !== 'object') return data;
  if (Array.isArray(data)) return data.map(customerBooking);
  const { configuration_revision, configuration_decided_at, paid_cancellation_window_minutes_snapshot,
    passcode, access_passcode, passcode_hash, passcode_ciphertext, passcode_iv, passcode_auth_tag,
    participant_status, ...result } = data;
  if (result.booking) result.booking = customerBooking(result.booking);
  if (result.bookings) result.bookings = customerBooking(result.bookings);
  return result;
}

module.exports = { customerOptions, customerBooking };
