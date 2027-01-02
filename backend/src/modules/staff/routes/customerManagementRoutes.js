const express = require('express');
const rateLimit = require('express-rate-limit');
const { canResetCredentials, requireSuperAdminReset, resetInput } = require('../services/credentialResetPolicy');
const { createScopedRecovery } = require('../../customer-identity/services/scopedPasswordRecovery');
const { requireAdminSession } = require('../middleware/requireAdminAuth');
const { isUuid } = require('../services/sessionVerification');
const { ManagementError, reject } = require('../services/staffManagementPolicy');
const { createCustomerManagement, grants, reasons } = require('../services/customerManagementService');
const { successResponse, errorResponse } = require('../../../shared/http/apiResponse');

function createCustomerManagementRoutes(pool, env = process.env, options = {}) {
  const router = express.Router();
  const service = createCustomerManagement(pool);
  // Reuse the configured, verified customer email delivery; never accept an alternate
  // recipient or expose a reset token through the Admin API.
  const send = options.sendRecovery ?? (env.FITPOD_PASSWORD_RECOVERY === 'true'
    ? require('../../customer-identity/services/passwordRecovery').delivery(env) : null);
  const recovery = createScopedRecovery(pool, send, env.FITPOD_RESET_TEST_RECIPIENT);
  const writers = grants(env.FITPOD_CUSTOMER_ADMIN_WRITE);
  const configuredOrigin = env.ADMIN_SESSION_ORIGIN || env.FITPOD_SHARED_STAFF_ADMIN_ORIGIN;
  const origin = URL.parse(configuredOrigin || '');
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
  }, requireAdminSession);
  router.use((req, res, next) => {
    const actor = req.user.id.toLowerCase();
    const canManage = writers.has(actor) && req.adminPermissions.has('admin.users.manage');
    if (!req.adminPermissions.has('admin.users.read') ||
        (req.method !== 'GET' && !canManage))
      reject(403, 'Customer management access denied.');
    if (
      origin?.protocol !== 'https:' || origin.origin !== configuredOrigin ||
      req.get('host') !== origin.host ||
      ((req.method !== 'GET' || req.get('origin')) && req.get('origin') !== origin.origin)
    )
      reject(403, 'Invalid Admin origin.');
    res.locals.canManage = canManage;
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
    endpoint(async (req) => {
      const customer = await service.detail(req.params.id);
      const allowed = req.res.locals.canManage && canResetCredentials(req.user, req.adminPermissions);
      return { ...customer, canManage: req.res.locals.canManage, reasons,
        canResetPassword: Boolean(allowed && customer.status === 'ACTIVE'
          && ['password', 'both'].includes(customer.method) && await recovery.available()) };
    }),
  );
  router.get(
    '/:id/audit-logs',
    endpoint((req) => service.history(req.params.id)),
  );
  router.patch(
    '/:id/status',
    express.json({ limit: '2kb', inflate: false }),
    endpoint((req) => service.change(req.user, req.params.id, req.body)),
  );
  router.post(
    '/:id/password-reset',
    requireSuperAdminReset,
    rateLimit({ windowMs: 60_000, limit: 8, handler: (_req, res) => errorResponse(res, 'Too many reset requests.', 429) }),
    express.json({ limit: '2kb', inflate: false }),
    endpoint(async req => {
      const input = resetInput(req.body);
      const customer = await service.detail(req.params.id);
      if (customer.version !== input.version) reject(409, 'Reload this customer before requesting recovery.');
      if (customer.status !== 'ACTIVE' || !['password', 'both'].includes(customer.method))
        reject(409, 'Email password recovery is unavailable for this account.');
      if (!await recovery.available()) reject(503, 'Verified customer recovery delivery is unavailable.');
      const result = await recovery.requestByAdmin(req.user, customer, input);
      if (result === 'cooldown') reject(429, 'A recent recovery request already exists. Try again shortly.');
      if (result !== 'accepted') reject(409, 'Recovery is unavailable or the customer record changed.');
      return { status: 'ACCEPTED' };
    }),
  );
  // Express error middleware requires four arguments.
  router.use((error, _req, res, _next) => {
    if (error instanceof ManagementError) return errorResponse(res, error.message, error.status);
    if (error.code === '42501') return errorResponse(res, 'Customer management access denied.', 403);
    if (error.type?.startsWith('entity.') || error.status === 415)
      return errorResponse(res, 'Invalid request.', 400);
    if (['55P03', '40001', '40P01'].includes(error.code))
      return errorResponse(res, 'Refresh and try again.', 409);
    return errorResponse(res, 'Customer management unavailable.', 500);
  });
  return router;
}
module.exports = { createCustomerManagementRoutes };
