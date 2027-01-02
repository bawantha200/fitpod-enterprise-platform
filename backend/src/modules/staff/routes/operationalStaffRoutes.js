const express = require('express');
const rateLimit = require('express-rate-limit');
const { createStaffPortalService } = require('../services/staffPortalService');
const { isUuid } = require('../services/sessionVerification');
const { maximumBytes } = require('../services/operationalStaffPassword');

const cookie = '__Host-fitpod-operational-staff';
const cookieOptions = { httpOnly: true, secure: true, sameSite: 'strict', path: '/' };
const messages = {
  400: 'Invalid Staff request.',
  401: 'Sign-in failed or your Staff session has ended.',
  403: 'Staff access denied.',
  404: 'Menu item unavailable.',
  409: 'This item changed. Review the latest availability and try again.',
  429: 'Too many requests. Try again shortly.',
  503: 'The Staff Portal is temporarily unavailable.',
};

function tokenFromRequest(req) {
  const matches = (req.get('cookie') ?? '').split(';').map(value => value.trim())
    .filter(value => value.startsWith(cookie + '='));
  if (matches.length !== 1) return null;
  const token = matches[0].slice(cookie.length + 1);
  return /^[A-Za-z0-9_-]{43}$/.test(token) ? token : null;
}

function hasFields(body, ...fields) {
  return body && typeof body === 'object' && !Array.isArray(body)
    && Object.keys(body).length === fields.length && fields.every(field => Object.hasOwn(body, field));
}

const statusPermission = Object.freeze({
  accepted: 'cafe.orders.accept',
  rejected: 'cafe.orders.reject',
  preparing: 'cafe.orders.prepare',
  ready: 'cafe.orders.mark_ready',
  completed: 'cafe.orders.complete',
});

function createOperationalStaffRouter({ pool, origin, setup, shared = false, cafeOrderOperations, saveInventory, readSamples, readInventory, checkCompromised, authorizePasswordWrite }) {
  const parsed = new URL(origin);
  if (origin !== parsed.origin || (shared ? parsed.protocol !== 'https:'
    : process.env.NODE_ENV === 'production' || parsed.hostname !== 'localhost')) {
    throw new Error('Operational Staff origin is not permitted.');
  }
  const router = express.Router();
  const service = createStaffPortalService(pool, { shared, checkCompromised });
  const error = (res, status, message = messages[status]) => res.status(status).json({ message });
  router.use((req, res, next) => {
    res.set('Cache-Control', 'no-store');
    if (req.get('host') !== parsed.host || req.get('x-fitpod-operational-staff') !== 'v1'
      || req.get('authorization') || (req.get('origin') && req.get('origin') !== origin)
      || (req.method !== 'GET' && req.get('origin') !== origin)
      || (req.get('sec-fetch-site') && req.get('sec-fetch-site') !== 'same-origin')) {
      return error(res, 403);
    }
    next();
  });
  router.use(rateLimit({ windowMs: 60_000, limit: 240, handler: (_req, res) => error(res, 429) }));
  if (setup) router.use(setup);
  const json = express.json({ limit: '4kb', inflate: false });
  const handle = (work, { authenticated = true } = {}) => async (req, res) => {
    const token = tokenFromRequest(req);
    if (authenticated && !token) return error(res, 401);
    try {
      const result = await work(req, token, res);
      if (res.locals.cafeOrdersUnavailable && Array.isArray(result.data?.permissions)) {
        result.data.permissions = result.data.permissions.filter(code => !code.startsWith('cafe.orders.'));
      }
      if (result.token) res.cookie(cookie, result.token, { ...cookieOptions, maxAge: 12 * 60 * 60 * 1000 });
      if (result.status === 204) {
        res.clearCookie(cookie, cookieOptions);
        return res.sendStatus(204);
      }
      return result.status === 200 ? res.json({ data: result.data }) : error(res, result.status, result.message);
    } catch {
      return error(res, 503);
    }
  };

  if (cafeOrderOperations) {
    const { controller, validators, validateRequest } = cafeOrderOperations;
    if (!controller || !validators || typeof validateRequest !== 'function') {
      throw new TypeError('Café order operations require controllers, validators, and validateRequest.');
    }

    router.use('/cafe/orders', (_req, res, next) => res.locals.cafeOrdersUnavailable ? error(res, 503) : next());
    const authorizeCafeOrder = (permissionForRequest) => async (req, res, next) => {
      const token = tokenFromRequest(req);
      if (!token) return error(res, 401);
      const permission = typeof permissionForRequest === 'function'
        ? permissionForRequest(req)
        : permissionForRequest;
      try {
        const access = await service.authorizeCafeOrder(token, permission);
        if (access.status !== 200) return error(res, access.status);
        req.user = access.data;
        return next();
      } catch {
        return error(res, 503);
      }
    };

    const runCafeController = (handler) => async (req, res) => {
      const sendFailure = (failure) => {
        const status = [400, 403, 404, 409].includes(failure?.statusCode) ? failure.statusCode : 503;
        return res.status(status).json({
          success: false,
          message: status === 503 ? messages[503] : failure.message,
        });
      };
      try {
        await handler(req, res, sendFailure);
      } catch (failure) {
        return sendFailure(failure);
      }
    };

    router.get('/cafe/orders',
      authorizeCafeOrder('cafe.orders.read'),
      validators.staffListValidators, validateRequest, runCafeController(controller.listStaffOrders));
    router.get('/cafe/orders/:orderId',
      authorizeCafeOrder('cafe.orders.read'),
      validators.orderIdValidator, validateRequest, runCafeController(controller.getStaffOrder));
    router.post('/cafe/orders/walk-in',
      authorizeCafeOrder('cafe.orders.create_walk_in'),
      json, validators.walkInOrderValidators, validateRequest, runCafeController(controller.createWalkInOrder));
    router.patch('/cafe/orders/:orderId/status',
      authorizeCafeOrder(undefined),
      json, validators.updateStatusValidators, validateRequest,
      authorizeCafeOrder((req) => statusPermission[req.body.status] ?? null),
      runCafeController(controller.updateStaffStatus));

    const reports = cafeOrderOperations.reports;
    if (reports) {
      if (!reports.controller || !Array.isArray(reports.validators?.reportValidators)
        || typeof reports.controller.getStaffReport !== 'function' || typeof reports.validateRequest !== 'function') {
        throw new TypeError('CafÃ© Staff reports require a controller, validators, and validateRequest.');
      }
      router.get('/cafe/reports', async (req, res, next) => {
        const token = tokenFromRequest(req);
        if (!token) return error(res, 401);
        try {
          const access = await service.identity(token);
          if (access.status !== 200) return error(res, access.status);
          if (!access.data.permissions.includes('operations.cafe_reports.read')) return error(res, 403);
          req.user = access.data;
          return next();
        } catch {
          return error(res, 503);
        }
      }, reports.validators.reportValidators, reports.validateRequest, runCafeController(reports.controller.getStaffReport));
    }
  }

  router.post('/auth/login', rateLimit({ windowMs: 60_000, limit: 12, handler: (_req, res) => error(res, 429) }), json,
    handle((req, token) => {
      const body = req.body;
      if (!hasFields(body, 'email', 'password') || typeof body.email !== 'string' || typeof body.password !== 'string'
        || body.email.length > 255 || !/^\S+@\S+\.\S+$/.test(body.email.trim())
        || !body.password || Buffer.byteLength(body.password) > 72) return { status: 400 };
      return service.login({ email: body.email.trim().toLowerCase(), password: body.password }, token);
    }, { authenticated: false }));
  router.get('/auth/me', handle((_req, token) => service.identity(token)));
  router.get('/auth/session', handle((_req, token) => service.identity(token)));
  router.post('/auth/refresh', handle((_req, token) => service.identity(token)));
  router.post('/auth/activity', handle((_req, token) => service.activity(token)));
  router.post('/auth/logout', handle((_req, token) => service.logout(token), { authenticated: false }));
  const passwordGate = !shared ? [] : [authorizePasswordWrite ?? ((_req, res) => error(res, 503))];
  router.post('/auth/password', rateLimit({ windowMs: 60_000, limit: 10, handler: (_req, res) => error(res, 429) }), ...passwordGate, json,
    handle((req, token) => {
      const body = req.body;
      if (!hasFields(body, 'currentPassword', 'newPassword', 'confirmation')
        || typeof body.currentPassword !== 'string' || !body.currentPassword || Buffer.byteLength(body.currentPassword) > maximumBytes) {
        return { status: 400 };
      }
      return service.changePassword(token, body);
    }));
  if (saveInventory) {
    router.post('/inventory/entries/:action', express.json({ limit:'12kb', inflate:false }),
      handle(async (req, token) => {
        const access = await service.identity(token);
        if (access.status !== 200) return access;
        return saveInventory(req.params.action, req.body, access.data);
      }));
  }
  // readSamples is retained only for disposable isolated fixtures. Production
  // wiring supplies readInventory, which is required to read the public M05
  // projection and never falls back to m05_demo.
  const inventoryReader = readInventory || readSamples;
  if (inventoryReader) {
    router.get('/inventory/reports/export', handle(async (_req, token) => {
      const access = await service.identity(token);
      if (access.status !== 200) return access;
      const { permissions } = access.data;
      if (!['read','export'].every(key => permissions.includes('operations.inventory_reports.' + key))) {
        return { status: 403 };
      }
      return { status: 200, data: { allowExport: true } };
    }));
    router.get('/inventory/samples/:page', handle(async (req, token, res) => {
      const access = await service.identity(token);
      if (access.status !== 200) return access;
      if (req.params.page === 'cafe-orders') {
        if (res.locals.cafeOrdersUnavailable) return {status:503};
        const offset = req.query.offset ?? '0';
        if (typeof offset !== 'string' || !/^\d{1,9}$/.test(offset)) return {status:400};
        return inventoryReader(req.params.page, access.data.permissions, Number(offset));
      }
      return inventoryReader(req.params.page, access.data.permissions);
    }));
  }
  router.get('/inventory/recipes', handle((_req, token) => service.recipes(token)));
  router.post('/inventory/recipes', express.json({ limit: '8kb', inflate: false }),
    handle((req, token) => service.createRecipe(token, req.body)));
  router.get('/cafe/menu', handle((_req, token) => service.items(token)));
  router.get('/cafe/categories', handle((_req, token) => service.categories(token)));
  router.patch('/cafe/menu/:itemId/availability', json, handle((req, token) => {
    const { itemId } = req.params;
    if (!isUuid(itemId) || !hasFields(req.body, 'isAvailable', 'version')
      || typeof req.body.isAvailable !== 'boolean' || typeof req.body.version !== 'string'
      || !req.body.version || req.body.version.length > 80) return { status: 400 };
    return service.setAvailability(token, { itemId, ...req.body });
  }));
  router.use((_error, _req, res, _next) => error(res, 400));
  router.use((_req, res) => error(res, 404));
  return router;
}

module.exports = { createOperationalStaffRouter };
