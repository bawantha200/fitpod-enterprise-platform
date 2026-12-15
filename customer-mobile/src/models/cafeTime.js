/**
 * cafeTime.js  (Model layer)
 * ------------------------------------------------------------------
 * Turns dates into the short texts used on the cafe screens, like
 * "Today, 27 Oct · 10:00 AM". Names are written out here (not taken
 * from the phone) so they read the same on every device.
 * ------------------------------------------------------------------
 */
const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

const pad = (number) => String(number).padStart(2, '0');
const startOfDay = (date) => new Date(date.getFullYear(), date.getMonth(), date.getDate());

/** Whole days from `now`'s day to the date's day (0 = today, 1 = tomorrow). */
function dayDifference(date, now) {
  return Math.round((startOfDay(date) - startOfDay(now)) / (24 * 60 * 60 * 1000));
}

/** "10:00 AM" */
export function formatClock(dateLike) {
  const date = new Date(dateLike);
  const hours = date.getHours();
  const twelveHour = hours % 12 === 0 ? 12 : hours % 12;
  return `${pad(twelveHour)}:${pad(date.getMinutes())} ${hours < 12 ? 'AM' : 'PM'}`;
}

/** "27 Oct" */
export function formatShortDate(dateLike) {
  const date = new Date(dateLike);
  return `${date.getDate()} ${MONTH_SHORT[date.getMonth()]}`;
}

/** "27 Oct 2026" */
export function formatFullDate(dateLike) {
  const date = new Date(dateLike);
  return `${formatShortDate(date)} ${date.getFullYear()}`;
}

/** "Today", "Tomorrow", or "Fri" for any other day. */
export function formatDayWord(dateLike, now = new Date()) {
  const date = new Date(dateLike);
  const difference = dayDifference(date, now);
  if (difference === 0) return 'Today';
  if (difference === 1) return 'Tomorrow';
  return DAY_SHORT[date.getDay()];
}

/** "Today, 27 Oct · 10:00 AM" */
export function formatPickup(dateLike, now = new Date()) {
  return `${formatDayWord(dateLike, now)}, ${formatShortDate(dateLike)} · ${formatClock(dateLike)}`;
}

/** "Today at 10:00 AM" */
export function formatPickupSentence(dateLike, now = new Date()) {
  return `${formatDayWord(dateLike, now)} at ${formatClock(dateLike)}`;
}
