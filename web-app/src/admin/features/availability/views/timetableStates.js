const blue = 'border-sky-400/40 bg-sky-400/10 text-sky-300';
const orange = 'border-orange-400/40 bg-orange-400/10 text-orange-300';
const grey = 'border-adm-line bg-adm-chip text-adm-muted';
export const historicalScheduleNote = 'Historical booking rules are unavailable for this date because it predates the booking configuration baseline.';
export const states = {
  available: ['Available', 'border-adm-green/40 bg-adm-green-bg text-adm-green'],
  individual: ['Confirmed individual booking', blue],
  group: ['Confirmed group booking', blue],
  hold: ['Active reservation hold', 'border-violet-400/40 bg-violet-400/10 text-violet-300'],
  cleaning: ['Scheduled cleaning', orange],
  buffer: ['Booking cleaning buffer', orange],
  blocked: ['Blocked', 'border-adm-red/40 bg-adm-red-bg text-adm-red'],
  closed: ['Closed', grey],
  completed: ['Completed booking', 'border-slate-400/40 bg-slate-400/10 text-slate-200'],
  cancelled: ['Cancelled booking', 'border-rose-400/60 text-rose-300'],
  past: ['Past period', grey],
  unavailable: ['No bookable slot', grey],
  unknown: ['Historical schedule', grey],
};
