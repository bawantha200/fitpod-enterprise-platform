import { addDays, isDateKey } from '../../booking-management/models/bookingDates.js';

export const bookingStates = {
  CONFIRMED: ['Confirmed', '#669900'],
  COMPLETED: ['Completed', '#2f925b'],
  PENDING: ['Pending', '#bc791c'],
  CANCELLED: ['Cancelled', '#bd5151'],
  EXPIRED: ['Expired', '#808080'],
};

export function dashboardRange(preset, today, custom) {
  if (preset !== 'custom') return { from: addDays(today, 1 - Number(preset)), to: today };
  const { from, to } = custom;
  if (!isDateKey(from) || !isDateKey(to) || from < '2000-01-01' || from > to || to > today
      || (Date.parse(to) - Date.parse(from)) / 86_400_000 >= 90) {
    return null;
  }
  return { from, to };
}

export function totals(series) {
  return series.reduce((summary, point) => ({
    current: summary.current + point.current,
    previous: summary.previous + point.previous,
    completed: summary.completed + point.completed,
    previousCompleted: summary.previousCompleted + point.previousCompleted,
  }), { current: 0, previous: 0, completed: 0, previousCompleted: 0 });
}

export function trendBuckets(series) {
  const size = series.length > 35 ? 7 : 1;
  return Array.from({ length: Math.ceil(series.length / size) }, (_, index) => {
    const points = series.slice(index * size, (index + 1) * size);
    return { ...totals(points), day: points[0].day, end: points.at(-1).day,
      previousDay: points[0].previousDay, previousEnd: points.at(-1).previousDay };
  });
}

export function previousComparison(current, previous) {
  if (previous === 0) return current === 0 ? 'No change · both periods zero' : 'Previous period: 0 · percentage unavailable';
  const change = (current - previous) / previous;
  return new Intl.NumberFormat('en', { style: 'percent', maximumFractionDigits: 1, signDisplay: 'exceptZero' }).format(change)
    + ' vs previous period';
}
