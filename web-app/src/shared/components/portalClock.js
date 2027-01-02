const timeZone = 'Asia/Colombo';
const dateFormat = new Intl.DateTimeFormat('en-GB', {
  timeZone, weekday: 'long', day: '2-digit', month: 'long', year: 'numeric',
});
const timeFormat = new Intl.DateTimeFormat('en-GB', {
  timeZone, hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
});

export function formatPortalClock(instant) {
  return { date: dateFormat.format(instant), time: timeFormat.format(instant) };
}

export function startPortalClock(onTick) {
  const timer = setInterval(() => onTick(new Date()), 1000);
  return () => clearInterval(timer);
}
