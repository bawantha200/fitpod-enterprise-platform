const express = require('express');
const rateLimit = require('express-rate-limit');
const { createStaffPortalService } = require('../services/staffPortalService');
const { isUuid } = require('../services/sessionVerification');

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

function createOperationalStaffRouter({ pool, origin, setup, shared = false }) {
  const parsed = new URL(origin);
  if (origin !== parsed.origin || (shared ? parsed.protocol !== 'https:'
    : process.env.NODE_ENV === 'production' || parsed.hostname !== 'localhost')) {
    throw new Error('Operational Staff origin is not permitted.');
  }
  const router = express.Router();
  const service = createStaffPortalService(pool, { shared });
  const error = (res, status) => res.status(status).json({ message: messages[status] });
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
      const result = await work(req, token);
      if (result.token) res.cookie(cookie, result.token, { ...cookieOptions, maxAge: 12 * 60 * 60 * 1000 });
      if (result.status === 204) {
        res.clearCookie(cookie, cookieOptions);
        return res.sendStatus(204);
      }
      return result.status === 200 ? res.json({ data: result.data }) : error(res, result.status);
    } catch {
      return error(res, 503);
    }
  };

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
