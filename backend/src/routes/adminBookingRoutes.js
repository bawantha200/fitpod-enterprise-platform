const { Router } = require('express');
const validateRequest = require('../middleware/validateRequest');
const { errorResponse } = require('../utils/apiResponse');
const { createAdminBookingController } = require('../controllers/adminBookingController');
const {
  summaryQueryValidators, reservationsQueryValidators, bookingDetailsValidators, calendarQueryValidators, exportQueryValidators,
} = require('../validators/adminBookingValidators');

// Mount at /api/admin/bookings only after User Accounts supplies and approves requireAdminAuth.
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
  router.get('/summary', summaryQueryValidators, validateRequest, handlers.summary);
  router.get('/calendar', calendarQueryValidators, validateRequest, (req, res, next) => handlers.calendar(req, res, next));
  router.get('/export/preview', exportQueryValidators, validateRequest, (req, res, next) => handlers.exportPreview(req, res, next));
  router.get('/export.csv', exportQueryValidators, validateRequest, (req, res, next) => handlers.exportCsv(req, res, next));
  router.get('/', reservationsQueryValidators, validateRequest, handlers.list);
  // Keep named reporting routes above this UUID route.
  router.get('/:bookingId', bookingDetailsValidators, validateRequest, (req, res, next) => handlers.details(req, res, next));
  return router;
}

module.exports = { createAdminBookingRouter };
