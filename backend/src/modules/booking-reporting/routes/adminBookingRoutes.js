const { requireAdminPermission } = require('../../staff/middleware/requireAdminAuth');
const { Router } = require('express');
const validateRequest = require('../../../shared/http/validateRequest');
const { errorResponse } = require('../../../shared/http/apiResponse');
const { createAdminBookingController } = require('../controllers/adminBookingController');
const {
  summaryQueryValidators, reservationsQueryValidators, bookingDetailsValidators, calendarQueryValidators, exportQueryValidators,
  dashboardQueryValidators, dashboardRecentQueryValidators,
} = require('../validators/adminBookingValidators');

// The main app supplies the shared staff Admin guard at /api/admin/bookings.
function createAdminBookingRouter({ requireAdminAuth, controller } = {}) {
  const router = Router();
  router.use((req, res, next) => {
    res.set('Cache-Control', 'no-store');
    return next();
  });

  if (typeof requireAdminAuth !== 'function') {
    router.use((req, res) => errorResponse(res, 'Admin booking authorization is unavailable.', 503));
    return router;
  }

  router.use(requireAdminAuth);
  const handlers = controller ?? createAdminBookingController();
  router.get('/summary', requireAdminPermission('admin.bookings.read'), summaryQueryValidators, validateRequest, handlers.summary);
  router.get('/dashboard', requireAdminPermission('admin.bookings.read'), dashboardQueryValidators, validateRequest,
    (req, res, next) => handlers.gymDashboard(req, res, next));
  router.get('/dashboard/recent', requireAdminPermission('admin.bookings.read'), dashboardRecentQueryValidators, validateRequest,
    (req, res, next) => handlers.gymDashboardRecent(req, res, next));
  router.get('/calendar', requireAdminPermission('admin.bookings.read'), calendarQueryValidators, validateRequest, (req, res, next) => handlers.calendar(req, res, next));
  router.get('/export/preview', requireAdminPermission('admin.bookings.export'), exportQueryValidators, validateRequest, (req, res, next) => handlers.exportPreview(req, res, next));
  router.get('/export.csv', requireAdminPermission('admin.bookings.export'), exportQueryValidators, validateRequest, (req, res, next) => handlers.exportCsv(req, res, next));
  router.get('/', requireAdminPermission('admin.bookings.read'), reservationsQueryValidators, validateRequest, handlers.list);
  // Keep named reporting routes above this UUID route.
  router.get('/:bookingId', requireAdminPermission('admin.bookings.read'), bookingDetailsValidators, validateRequest, (req, res, next) => handlers.details(req, res, next));
  return router;
}

module.exports = { createAdminBookingRouter };
