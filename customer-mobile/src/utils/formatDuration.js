export const formatDuration = (durationMinutes) => {
  const total = typeof durationMinutes === 'string' ? Number(durationMinutes) : durationMinutes;
  if (!Number.isInteger(total) || total <= 0) return '';

  const hours = Math.floor(total / 60);
  const minutes = total % 60;
  const hourLabel = hours ? `${hours} ${hours === 1 ? 'hour' : 'hours'}` : '';
  const minuteLabel = minutes ? `${minutes} ${minutes === 1 ? 'minute' : 'minutes'}` : '';
  return [hourLabel, minuteLabel].filter(Boolean).join(' ');
};
