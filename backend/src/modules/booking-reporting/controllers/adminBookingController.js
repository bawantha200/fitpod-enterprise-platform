const { matchedData } = require('express-validator');
const { successResponse, errorResponse } = require('../../../shared/http/apiResponse');
const { createAdminBookingService } = require('../services/adminBookingService');
const { AdminCalendarError } = require('../services/adminBookingCalendarService');
const { AdminBookingExportError } = require('../services/adminBookingExportService');

function createAdminBookingController(service = createAdminBookingService()) {
  const handle = (method, successMessage, failureMessage) => async (req, res, next) => {
    try {
      const data = await service[method](matchedData(req, { locations: ['query'] }));
      return successResponse(res, successMessage, data);
    } catch (cause) {
      return next(new Error(failureMessage, { cause }));
    }
  };

  return {
    summary: handle('getSummary', 'Booking summary retrieved successfully.', 'Unable to retrieve the booking summary.'),
    gymDashboard: handle('getGymDashboard', 'Gym booking analytics retrieved.', 'Unable to retrieve gym booking analytics.'),
    gymDashboardRecent: handle('listGymDashboardRecent', 'Recent gym bookings retrieved.', 'Unable to retrieve recent gym bookings.'),
    list: handle('listReservations', 'Reservations retrieved successfully.', 'Unable to retrieve reservations.'),
    exportPreview: handle('previewExport', 'Booking export preview retrieved successfully.', 'Unable to retrieve the booking export preview.'),
    exportCsv: async (req, res, next) => {
      try {
        const { filename, csv } = await service.downloadExport(matchedData(req, { locations: ['query'] }));
        if (res.destroyed) return;
        return res.set({
          'Content-Type': 'text/csv; charset=utf-8',
          'Content-Disposition': `attachment; filename="${filename}"`,
          'X-Content-Type-Options': 'nosniff',
        }).send(csv);
      } catch (cause) {
        if (res.destroyed) return;
        if (cause instanceof AdminBookingExportError) return errorResponse(res, cause.message, 422);
        return next(new Error('Unable to download the booking export.', { cause }));
      }
    },
    calendar: async (req, res, next) => {
      try {
        const calendar = await service.getCalendar(matchedData(req, { locations: ['query'] }));
        if (!calendar) return errorResponse(res, 'Pod not found.', 404);
        return successResponse(res, 'Booking calendar retrieved successfully.', calendar);
      } catch (cause) {
        if (cause instanceof AdminCalendarError) return errorResponse(res, cause.message, cause.statusCode);
        return next(new Error('Unable to retrieve the booking calendar.', { cause }));
      }
    },
    details: async (req, res, next) => {
      try {
        const { bookingId } = matchedData(req, { locations: ['params'] });
        const booking = await service.getDetails(bookingId);
        if (!booking) return errorResponse(res, 'Booking not found.', 404);
        return successResponse(res, 'Booking details retrieved successfully.', booking);
      } catch (cause) {
        return next(new Error('Unable to retrieve booking details.', { cause }));
      }
    },
  };
}

module.exports = { createAdminBookingController };
