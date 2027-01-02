const { createAdminBookingRepository } = require('../repositories/adminBookingRepository');
const { createAdminBookingCalendarService } = require('./adminBookingCalendarService');
const { createAdminBookingExportService } = require('./adminBookingExportService');

function createAdminBookingService(repository = createAdminBookingRepository()) {
  return {
    ...createAdminBookingExportService(repository),
    getCalendar: createAdminBookingCalendarService(repository),
    getGymDashboard: (filters) => repository.getGymDashboard(filters),
    listGymDashboardRecent: (filters) => repository.listGymDashboardRecent(filters),
    async getSummary({ podId }) {
      const summary = await repository.getSummary({ podId });
      return {
        totalBookings: Number(summary.total_bookings),
        upcomingBookings: Number(summary.upcoming_bookings),
        completedBookings: Number(summary.completed_bookings),
        pendingBookings: Number(summary.pending_bookings),
        cancelledBookings: Number(summary.cancelled_bookings),
        expiredBookings: Number(summary.expired_bookings),
        asOf: summary.as_of,
      };
    },
    async listReservations(filters) {
      const { page = 1, pageSize = 10 } = filters;
      const result = await repository.listReservations({ ...filters, page, pageSize });
      return { items: result.items, filteredTotal: Number(result.filtered_total), page, pageSize };
    },
    async getDetails(bookingId) {
      return repository.getDetails(bookingId);
    },
  };
}

module.exports = { createAdminBookingService };
