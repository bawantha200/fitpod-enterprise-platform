export const BOOKING_TIME_ZONE = 'Asia/Colombo';
export const MINUTE = 60_000;
const UNAVAILABLE = 'Unavailable';

const formatter = (options) => new Intl.DateTimeFormat('en-GB', {
  timeZone: BOOKING_TIME_ZONE,
  ...options,
});

const keyFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: BOOKING_TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit',
});
const offsetFormatter = formatter({ timeZoneName: 'longOffset' });
const dateFormatter = formatter({ day: '2-digit', month: 'short', year: 'numeric' });
const dayFormatter = formatter({ weekday: 'short', day: 'numeric', month: 'short' });
const timeFormatter = formatter({ hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const exactTimeFormatter = formatter({
  hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
});
const fractionalTimeFormatter = formatter({
  hour: '2-digit', minute: '2-digit', second: '2-digit', fractionalSecondDigits: 3, hourCycle: 'h23',
});

export function timestamp(value) {
  if (value instanceof Date) return value.getTime();
  if (typeof value === 'number') return Number.isFinite(new Date(value).getTime()) ? value : NaN;
  return typeof value === 'string' && /T.*(?:Z|[+-]\d{2}:\d{2})$/i.test(value)
    ? Date.parse(value)
    : NaN;
}

export function dateKey(value) {
  const time = timestamp(value);
  if (!Number.isFinite(time)) return '';
  const parts = Object.fromEntries(keyFormatter.formatToParts(time).map(({ type, value }) => [type, value]));
  return [parts.year, parts.month, parts.day].join('-');
}

export function isDateKey(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value || '')) return false;
  const date = new Date(value);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

// Resolve a local clock time using the Colombo offset, independent of the browser's zone.
export function localTimestamp(date, time = '00:00') {
  if (!isDateKey(date)) return NaN;
  const utcGuess = Date.parse(`${date}T${time}Z`);
  if (!Number.isFinite(utcGuess)) return NaN;
  const zone = offsetFormatter.formatToParts(utcGuess).find(({ type }) => type === 'timeZoneName').value;
  return Date.parse(`${date}T${time}${zone.slice(3) || 'Z'}`);
}

export function addDays(date, count) {
  const shifted = new Date(date);
  shifted.setUTCDate(shifted.getUTCDate() + count);
  return shifted.toISOString().slice(0, 10);
}

export function startOfWeek(date) {
  const weekday = new Date(date).getUTCDay();
  return addDays(date, -((weekday + 6) % 7));
}

function format(value, dateTimeFormatter) {
  const time = timestamp(value);
  return Number.isFinite(time) ? dateTimeFormatter.format(time) : UNAVAILABLE;
}

export const formatDate = (value) => format(value, dateFormatter);
export const formatDay = (date) => format(localTimestamp(date), dayFormatter);
export function formatTime(value, exact = false) {
  if (!exact) return format(value, timeFormatter);
  return format(value, timestamp(value) % 1000 ? fractionalTimeFormatter : exactTimeFormatter);
}

export function formatTimestamp(value, { milliseconds = true } = {}) {
  const time = timestamp(value);
  if (!Number.isFinite(time)) return UNAVAILABLE;
  const clock = milliseconds ? formatTime(time, true) : format(time, exactTimeFormatter);
  return `${formatDate(time)} at ${clock}`;
}

export function formatSessionTimes(start, end) {
  if (!Number.isFinite(timestamp(start)) || !Number.isFinite(timestamp(end))) return UNAVAILABLE;
  const endLabel = dateKey(start) === dateKey(end) ? formatTime(end) : `${formatDate(end)} ${formatTime(end)}`;
  return `${formatTime(start)} – ${endLabel}`;
}

export function sessionDuration(start, end) {
  const minutes = (timestamp(end) - timestamp(start)) / MINUTE;
  return minutes > 0 ? `${minutes} min` : UNAVAILABLE;
}
