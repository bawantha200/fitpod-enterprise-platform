/**
 * pickupSlots.js  (Model layer)
 * ------------------------------------------------------------------
 * The pickup times a customer can choose from: every 15 minutes,
 * starting at least 15 minutes from now, only while the cafe is open,
 * looking 24 hours ahead. Plain function, no React.
 * ------------------------------------------------------------------
 */
import { CAFE_HOURS, MIN_PICKUP_LEAD_MINUTES, PICKUP_STEP_MINUTES } from '../../constants/cafeSettings.js';
import { formatClock, formatDayWord } from '../../utils/cafeTime.js';

const MINUTE = 60 * 1000;

/** True if a time falls inside the cafe's opening hours. */
export function isWithinCafeHours(dateLike) {
  const hour = new Date(dateLike).getHours();
  return hour >= CAFE_HOURS.openHour && hour < CAFE_HOURS.closeHour;
}

/** The earliest pickup time allowed right now (not rounded). */
export const earliestPickupTime = (now = new Date()) => new Date(now.getTime() + MIN_PICKUP_LEAD_MINUTES * MINUTE);

/**
 * Returns [{ iso, dayWord, clock }] for the next 24 hours.
 * `dayWord` is "Today" or "Tomorrow", used to group the list.
 */
export function getPickupSlots(now = new Date()) {
  const step = PICKUP_STEP_MINUTES * MINUTE;
  const first = Math.ceil(earliestPickupTime(now).getTime() / step) * step;
  const last = now.getTime() + 24 * 60 * MINUTE;
  const slots = [];

  for (let time = first; time <= last; time += step) {
    const slot = new Date(time);
    if (isWithinCafeHours(slot)) {
      slots.push({ iso: slot.toISOString(), dayWord: formatDayWord(slot, now), clock: formatClock(slot) });
    }
  }
  return slots;
}
