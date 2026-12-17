import { bookingDateRange, createBookingCsv, defaultSort, sortBookings } from './bookingQueries.js';
import { dateKey } from './bookingDates.js';

export const bookingDateTypes = [
  ['createdAt', 'Booked Date'],
  ['sessionStart', 'Session Date'],
];

export const bookingDatePresets = [
  ['today', 'Today'], ['yesterday', 'Yesterday'], ['week', 'This Week'],
  ['month', 'This Month'], ['last30', 'Last 30 Days'], ['custom', 'Custom Range'],
];

export const defaultExportSelection = {
  dateType: 'createdAt', dateRange: 'today', startDate: '', endDate: '',
};

export function prepareBookingExport(bookings, selection, now) {
  const dateType = bookingDateTypes.find(([value]) => value === selection.dateType)?.[1];
  if (!dateType) return { error: 'Select a booking date type.', records: [] };
  const range = bookingDateRange(selection, now);
  if (!range.start || !range.end) return { dateType, error: range.error || 'Select a date range.', records: [] };

  const records = bookings.filter((booking) => {
    const date = dateKey(booking[selection.dateType]);
    return date >= range.start && date <= range.end;
  });
  const filenameType = selection.dateType === 'createdAt' ? 'booked-date' : 'session-date';
  const filenameRange = range.start === range.end ? range.start : range.start + '_to_' + range.end;
  return {
    ...range,
    dateType,
    dateField: selection.dateType,
    records: sortBookings(records, defaultSort),
    filename: 'fitpod-mock-bookings_' + filenameType + '_' + filenameRange + '.csv',
  };
}

// Replace this adapter with an authorized export endpoint when reports move to the server.
export function downloadMockBookingReport(report) {
  const csv = new Blob(['\uFEFF', createBookingCsv(report.records)], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(csv);
  const link = document.createElement('a');
  try {
    link.href = url;
    link.download = report.filename;
    document.body.append(link);
    link.click();
  } finally {
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1_000);
  }
}
