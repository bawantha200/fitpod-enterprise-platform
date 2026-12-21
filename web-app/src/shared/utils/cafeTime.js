const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

const pad = (number) => String(number).padStart(2, '0');
const startOfDay = (date) => new Date(date.getFullYear(), date.getMonth(), date.getDate());

function dayDifference(date, now) {
  return Math.round((startOfDay(date) - startOfDay(now)) / (24 * 60 * 60 * 1000));
}

/** "10:00 AM" with the original Cafe display's two-digit hour. */
export function formatClock(dateLike) {
  const date = new Date(dateLike);
  const hours = date.getHours();
  const twelveHour = hours % 12 === 0 ? 12 : hours % 12;
  return `${pad(twelveHour)}:${pad(date.getMinutes())} ${hours < 12 ? 'AM' : 'PM'}`;
}

export function formatShortDate(dateLike) {
  const date = new Date(dateLike);
  return `${date.getDate()} ${MONTH_SHORT[date.getMonth()]}`;
}

export function formatFullDate(dateLike) {
  const date = new Date(dateLike);
  return `${formatShortDate(date)} ${date.getFullYear()}`;
}

export function formatDayWord(dateLike, now = new Date()) {
  const date = new Date(dateLike);
  const difference = dayDifference(date, now);
  if (difference === 0) return 'Today';
  if (difference === 1) return 'Tomorrow';
  return DAY_SHORT[date.getDay()];
}

export function formatPickup(dateLike, now = new Date()) {
  return `${formatDayWord(dateLike, now)}, ${formatShortDate(dateLike)} · ${formatClock(dateLike)}`;
}

export function formatPickupSentence(dateLike, now = new Date()) {
  return `${formatDayWord(dateLike, now)} at ${formatClock(dateLike)}`;
}
