const express = require('express');
const rateLimit = require('express-rate-limit');
const { body, checkExact } = require('express-validator');
const { createStaffLoginHandler, getStaffIdentity, logoutStaff } = require('../controllers/staffAuthController');
const { adminRoles } = require('../services/adminPolicy');
const { requireAdminSession } = require('../middleware/requireAdminAuth');
const requireCafeStaffAuth = require('../middleware/requireCafeStaffAuth');
const validateRequest = require('../../../shared/http/validateRequest');
const { createStaffLoginService } = require('../services/staffLoginService');
const { apiResponse } = require('../../../shared/http/apiResponse');
const { validateEmail } = require('../../../shared/validation/commonValidators');
const { BROWSER_PROTOCOL } = require('../config/adminSessionProtocol');
const sessions = require('../controllers/staffPersistentSessionController');

const loginFields = checkExact([
  validateEmail('email', { strict: true }),
  body('password').isString().withMessage('Password must be a string').bail()
    .custom(value => value.length > 0 && Buffer.byteLength(value, 'utf8') <= 72)
    .withMessage('Password must contain 1 to 72 UTF-8 bytes'),
], { locations: ['body'], message: 'Only email and password are supported' });

function requireJson(req, res, next) {
  if (!req.is('application/json')) {
    return res.status(415).json(apiResponse(false, 'Content-Type must be application/json', null));
  }
  return next();
}

function handleLoginBodyError(error, req, res, next) {
  const status = [413, 415].includes(error.status) ? error.status : 400;
  const message = { 400: 'Invalid JSON request body', 413: 'Request body is too large', 415: 'Unsupported JSON encoding' }[status];
  return res.status(status).json(apiResponse(false, message, null));
}

function noStore(req, res, next) {
  res.set('Cache-Control', 'no-store');
  next();
}

function createStaffAuthRouter(logRequest, generalLimiter, persistent) {
  const router = express.Router();
  const login = createStaffLoginService();
  const limiter = rateLimit({
    windowMs: 60_000, limit: 5, standardHeaders: 'draft-7', legacyHeaders: false,
    message: apiResponse(false, 'Too many staff login attempts. Please try again later.', { code: 'STAFF_LOGIN_RATE_LIMITED' }),
  });
  const parseJson = express.json({ limit: '4kb', inflate: false });
  const limitSessionOperation = () => rateLimit({
    windowMs: 60_000, limit: 30, standardHeaders: 'draft-7', legacyHeaders: false,
    handler: (_req, res) => res.set('Retry-After', '60').status(429)
      .json(apiResponse(false, 'Too many staff session requests. Please try again later.', { code: 'STAFF_SESSION_RATE_LIMITED' })),
    message: apiResponse(false, 'Too many staff session requests. Please try again later.', { code: 'STAFF_SESSION_RATE_LIMITED' }),
  });

  for (const [path, portal, authorize] of [
    ['/admin/auth', { audience: 'fitpod-admin', role: adminRoles }, requireAdminSession],
    ['/cafe/auth', { audience: 'fitpod-cafe', role: 'CAFE_STAFF' }, requireCafeStaffAuth],
  ]) {
    if (persistent && authorize === requireAdminSession) {
      const browser = sessions.browserRequest();
      const optionalTab = sessions.browserRequest({ optionalTab: true });
      const logoutRequest = persistent.protocol === BROWSER_PROTOCOL
        ? sessions.browserRequest({ requireRef: true }) : optionalTab;
      const refreshLimiter = limitSessionOperation();
      const sessionLimiter = limitSessionOperation();
      const activityLimiter = limitSessionOperation();
      router.post(`${path}/login`, logRequest, noStore, optionalTab, limiter, requireJson, parseJson, handleLoginBodyError,
        loginFields, validateRequest, sessions.createLogin(login, portal));
      router.get(`${path}/me`, logRequest, noStore, generalLimiter, authorize, sessions.identity);
      router.post(`${path}/refresh`, logRequest, noStore, browser, refreshLimiter, sessions.noBody, sessions.refresh);
      router.get(`${path}/session`, logRequest, noStore, sessions.browserRequest({ sameOriginRead: true }),
        sessionLimiter, sessions.noBody, sessions.status);
      router.post(`${path}/activity`, logRequest, noStore, browser, activityLimiter, authorize, requireJson, parseJson,
        handleLoginBodyError, sessions.activity);
      router.post(`${path}/logout`, logRequest, noStore, logoutRequest, generalLimiter, sessions.noBody,
        sessions.authorizeLogout(authorize), sessions.logout);
      continue;
    }
    const protocolGuard = authorize === requireAdminSession ? [sessions.rejectSharedProtocol] : [];
    router.post(`${path}/login`, logRequest, noStore, ...protocolGuard, limiter, requireJson, parseJson, handleLoginBodyError,
      loginFields, validateRequest, createStaffLoginHandler(login, portal));
    router.get(`${path}/me`, logRequest, noStore, generalLimiter, authorize, getStaffIdentity);
    router.post(`${path}/logout`, logRequest, noStore, ...protocolGuard, generalLimiter, authorize, logoutStaff);
  }

  return router;
}

module.exports = { createStaffAuthRouter };
