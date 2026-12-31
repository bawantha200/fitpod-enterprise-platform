const express = require('express');
const requireAdminAuth = require('../middleware/requireAdminAuth');
const { isUuid } = require('../services/sessionVerification');
const { ManagementError, reject } = require('../services/staffManagementPolicy');
const { createCustomerManagement, grants, reasons } = require('../services/customerManagementService');
const { successResponse, errorResponse } = require('../../../shared/http/apiResponse');

function createCustomerManagementRoutes(pool, env = process.env) {
  const router = express.Router();
  const service = createCustomerManagement(pool);
  const readers = grants(env.FITPOD_CUSTOMER_ADMIN_READ);
  const writers = grants(env.FITPOD_CUSTOMER_ADMIN_WRITE);
  const origin = env.FITPOD_SHARED_STAFF_ADMIN_ORIGIN;
  const endpoint = (work) => async (req, res, next) => {
    try {
      successResponse(res, 'OK', await work(req));
    } catch (error) {
      next(error);
    }
  };
  router.use((_req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  }, requireAdminAuth);
  router.use((req, res, next) => {
    const actor = req.user.id.toLowerCase();
    if (!readers.has(actor) || (req.method !== 'GET' && !writers.has(actor)))
      reject(403, 'Customer management access denied.');
    if (
      !origin?.startsWith('https://') ||
      new URL(origin).origin !== origin ||
      req.get('host') !== new URL(origin).host ||
      ((req.method !== 'GET' || req.get('origin')) && req.get('origin') !== origin)
    )
      reject(403, 'Invalid Admin origin.');
    res.locals.canManage = writers.has(actor);
    next();
  });
  router.param('id', (_req, _res, next, id) => {
    if (!isUuid(id)) reject(400, 'Invalid customer ID.');
    next();
  });
  router.get(
    '/stats',
    endpoint(() => service.stats()),
  );
  router.get(
    '/',
    endpoint((req) => service.list(req.query)),
  );
  router.get(
    '/:id',
    endpoint(async (req) => ({
      ...(await service.detail(req.params.id)),
      canManage: req.res.locals.canManage,
      reasons,
    })),
  );
  router.get(
    '/:id/audit-logs',
    endpoint((req) => service.history(req.params.id)),
  );
  router.patch(
    '/:id/status',
    express.json({ limit: '2kb', inflate: false }),
    endpoint((req) => service.change(req.user.id, req.params.id, req.body)),
  );
  // Express error middleware requires four arguments.
  router.use((error, _req, res, _next) => {
    if (error instanceof ManagementError) return errorResponse(res, error.message, error.status);
    if (error.type?.startsWith('entity.') || error.status === 415)
      return errorResponse(res, 'Invalid request.', 400);
    if (['55P03', '40001', '40P01'].includes(error.code))
      return errorResponse(res, 'Refresh and try again.', 409);
    return errorResponse(res, 'Customer management unavailable.', 500);
  });
  return router;
}
module.exports = { createCustomerManagementRoutes };
