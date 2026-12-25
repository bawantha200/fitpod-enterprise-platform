const PERMITTED_MINUTES = new Set([60, 90, 120, 150, 180]);
const MINUTE_MS = 60000;

export const isPermittedDuration = (duration) => PERMITTED_MINUTES.has(Number(duration.durationMinutes));

export const indexBookingTimes = (durations, availability, options) => {
  const byStart = new Map();
  for (const duration of durations.filter(options ? d => d.id && Number.isInteger(d.durationMinutes) && d.durationMinutes > 0 : isPermittedDuration)) {
    if (options && availability[duration.id]?.selectionKey !== options.selectionKey) throw new Error("Booking settings changed.");
    for (const slot of availability[duration.id]?.slots || []) {
      const start = Date.parse(slot.startTime);
      const end = Date.parse(slot.endTime);
      if (end - start !== Number(duration.durationMinutes) * MINUTE_MS) continue;

      const options = byStart.get(start) || [];
      if (!options.some((option) => option.endTime.getTime() === end)) {
        options.push({ duration, slot, endTime: new Date(end) });
      }
      byStart.set(start, options);
    }
  }
  for (const options of byStart.values()) options.sort((left, right) => left.endTime - right.endTime);
  return new Map([...byStart].sort(([left], [right]) => left - right));
};

export const getBookingTimeSelection = (times, now, selectedStart, durationId) => {
  if (selectedStart > now) {
    const ends = times.get(selectedStart);
    if (ends?.length) {
      return { start: selectedStart, end: ends.find((option) => option.duration.id === durationId) || ends[0] };
    }
  }

  for (const [start, ends] of times) {
    if (start <= now) continue;
    const end = ends.find((option) => Number(option.duration.durationMinutes) === 60);
    if (end) return { start, end };
  }
  return null;
};
