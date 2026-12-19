const { BOOKING_TIMEZONE } = require('../repositories/adminBookingDateRange');
const { createAdminBookingCsv } = require('../utils/adminBookingExportCsv');

const MAX_EXPORT_DAYS = 366;
const MAX_EXPORT_ROWS = 10_000;

class AdminBookingExportError extends Error {}

function unavailableReason(count) {
  if (count === 0) return 'No bookings match the selected date range.';
  if (count > MAX_EXPORT_ROWS) return `This export exceeds ${MAX_EXPORT_ROWS.toLocaleString('en-US')} bookings. Select a smaller date range.`;
  return null;
}

function createAdminBookingExportService(repository) {
  return {
    async previewExport({ dateType, from, to }) {
      const result = await repository.getExportPreview({ dateType, from, to });
      const matchingCount = Number(result.matching_count);
      const reason = unavailableReason(matchingCount);
      return {
        dateType, from, to, timezone: BOOKING_TIMEZONE, matchingCount, format: 'CSV',
        exportable: reason === null, maxRows: MAX_EXPORT_ROWS, asOf: result.as_of, reason,
      };
    },
    async downloadExport({ dateType, from, to }) {
      const result = await repository.getExportRecords({ dateType, from, to }, MAX_EXPORT_ROWS);
      const count = Number(result.matching_count);
      const reason = unavailableReason(count);
      if (reason) throw new AdminBookingExportError(reason);
      if (result.records.length !== count) throw new Error('Export snapshot returned an inconsistent row count.');

      const type = dateType === 'sessionStart' ? 'session-date' : 'booked-date';
      return {
        filename: `fitpod-bookings-${type}-${from}-to-${to}.csv`,
        csv: createAdminBookingCsv(result.records),
      };
    },
  };
}

module.exports = { MAX_EXPORT_DAYS, MAX_EXPORT_ROWS, AdminBookingExportError, createAdminBookingExportService };
