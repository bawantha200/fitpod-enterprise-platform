// The range settings represent just one day. The API also clips buffer
// intervals at midnight, so compare displayed spans without inferring terms.
export function changeoverSummary({ settings, days = [] }, week) {
  const minutes = settings?.changeoverDurationMinutes;
  const spans = new Set();
  let missing = false;
  for (const day of days) {
    const covered = new Set();
    for (const buffer of day.changeoverBuffers ?? []) {
      const length = Date.parse(buffer.endTime) - Date.parse(buffer.startTime);
      if (length > 0) {
        spans.add(length);
        covered.add(buffer.bookingId);
      }
    }
    if (day.events?.some(event => event.blocksAvailability && !covered.has(event.id))) missing = true;
  }

  const knownDay = !week && days.length === 1 && days[0].availableSlots?.length > 0
    && Number.isInteger(minutes) && minutes > 0;
  const schedule = week ? 'Changeover may vary by day'
    : knownDay ? `${minutes} min scheduled changeover` : 'Scheduled changeover unavailable';
  const notes = [schedule];
  if (spans.size > 1) notes.push('Mixed booking buffer spans');
  else if (knownDay && spans.size && !spans.has(minutes * 60000)) notes.push('Booking buffer differs');
  if (missing) notes.push('Some booking buffers unavailable');
  return notes.join(' · ');
}
