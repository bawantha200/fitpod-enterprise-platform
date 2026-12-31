const { createHash } = require('node:crypto');
const { matchedData } = require('express-validator');
const { staffBearerToken, isUuid } = require('../services/sessionVerification');
const { BROWSER_PROTOCOL, BROWSER_COOKIE, browserRefreshDigest, isBrowserCredential } = require('../config/adminSessionProtocol');
const { browserSessionTiming } = require('../services/staffPersistentSessionService');
const { apiResponse } = require('../../../shared/http/apiResponse');

const cookiePrefix = '__Host-fitpod-admin-refresh-';
const tabPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const cookieOptions = { httpOnly: true, secure: true, sameSite: 'strict', path: '/' };
const maxTabCookies = 8;
const errors = {
  STAFF_LOGIN_INVALID: [401, 'Invalid staff credentials'],
  STAFF_SESSION_INVALID: [401, 'Invalid or expired staff session'],
  STAFF_SESSION_MISMATCH: [409, 'Staff session credentials do not match'],
  STAFF_REFRESH_CONFLICT: [409, 'Another request rotated this session'],
  STAFF_COOKIE_LIMIT: [431, 'Too many Admin session cookies'],
  STAFF_REQUEST_INVALID: [400, 'Invalid staff session request'],
  STAFF_REQUEST_FORBIDDEN: [403, 'Staff session request denied'],
  STAFF_SESSION_UNAVAILABLE: [503, 'Staff session is temporarily unavailable'],
};

function fail(res, code) {
  const [status, message] = errors[code];
  return res.status(status).json(apiResponse(false, message, { code }));
}

function requestHeader(req, name) {
  const values = req.headersDistinct[name];
  return values?.length > 1 ? null : values?.[0];
}

function readBrowserRequest(req, res, next, cookies, requireRef) {
  const sessionRef = requestHeader(req, 'x-fitpod-session-ref');
  if (requestHeader(req, 'x-fitpod-tab') !== undefined ||
    ((requireRef || sessionRef !== undefined) && (!isUuid(sessionRef) || sessionRef !== sessionRef.toLowerCase()))) {
    return fail(res, 'STAFF_REQUEST_INVALID');
  }
  const matches = cookies.split(';').map(part => part.trim()).filter(part => part.split('=', 1)[0].trim() === BROWSER_COOKIE);
  if (matches.length > 1) return fail(res, 'STAFF_REQUEST_INVALID');
  const match = matches[0];
  if (match && (!match.startsWith(BROWSER_COOKIE + '=') || !isBrowserCredential(match.slice(BROWSER_COOKIE.length + 1)))) {
    return fail(res, 'STAFF_REQUEST_INVALID');
  }
  req.adminSessionRequest = { mayAdd: true, sessionRef,
    cookie: match ? { digest: browserRefreshDigest(match.slice(BROWSER_COOKIE.length + 1)) } : undefined };
  return next();
}

function browserRequest({ optionalTab = false, sameOriginRead = false, requireRef = false } = {}) {
  return (req, res, next) => {
    const config = req.app.locals.adminPersistentSessions;
    if (!config?.service) return fail(res, 'STAFF_SESSION_UNAVAILABLE');
    const secure = req.socket.encrypted === true || (req.secure && requestHeader(req, 'x-forwarded-proto') === 'https');
    const local = config.localHttp && req.hostname === 'localhost'
      && ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress);
    const origin = requestHeader(req, 'origin');
    // Same-origin browser GETs can omit Origin. Fetch Metadata and the exact
    // trusted HTTPS authority establish the same-origin status request.
    const sameOrigin = sameOriginRead && req.method === 'GET' && origin === undefined
      && requestHeader(req, 'sec-fetch-site') === 'same-origin'
      && `${secure ? 'https' : 'http'}://${requestHeader(req, 'host')}` === config.origin;
    const shared = config.protocol === BROWSER_PROTOCOL;
    if ((!secure && !local) || (origin !== config.origin && !sameOrigin)
      || requestHeader(req, 'x-fitpod-staff-request') !== (shared ? BROWSER_PROTOCOL : '1')) {
      return fail(res, 'STAFF_REQUEST_FORBIDDEN');
    }

    const cookies = req.headers.cookie ?? '';
    if (Buffer.byteLength(cookies) > 4096) return fail(res, 'STAFF_COOKIE_LIMIT');
    if (shared) return readBrowserRequest(req, res, next, cookies, requireRef);
    const tabSelector = requestHeader(req, 'x-fitpod-tab');
    if ((tabSelector !== undefined || !optionalTab) && !tabPattern.test(tabSelector)) {
      return fail(res, 'STAFF_REQUEST_INVALID');
    }
    const tabCookies = cookies.split(';').map(part => part.trim()).filter(part => part.startsWith(cookiePrefix));
    if (tabCookies.length > maxTabCookies) return fail(res, 'STAFF_COOKIE_LIMIT');
    const name = cookiePrefix + tabSelector + '=';
    const matching = tabCookies.filter(part => part.startsWith(name));
    const raw = matching[0]?.slice(name.length);
    if (matching.length > 1 || (raw !== undefined &&
      (!/^[A-Za-z0-9_-]{43}$/.test(raw) || Buffer.from(raw, 'base64url').toString('base64url') !== raw))) {
      return fail(res, 'STAFF_REQUEST_INVALID');
    }
    req.adminSessionRequest = { tabSelector, mayAdd: tabCookies.length < maxTabCookies,
      cookie: raw ? { tabSelector, digest: createHash('sha256').update(raw).digest() } : undefined };
    return next();
  };
}

function rejectSharedProtocol(req, res, next) {
  if (req.headersDistinct['x-fitpod-staff-request']?.includes(BROWSER_PROTOCOL)) {
    return fail(res, 'STAFF_REQUEST_FORBIDDEN');
  }
  return next();
}

function noBody(req, res, next) {
  if (req.headers['transfer-encoding'] || Number(req.headers['content-length'] ?? 0) !== 0) {
    return fail(res, 'STAFF_REQUEST_INVALID');
  }
  return next();
}

function withSessionService(handler) {
  return async (req, res) => {
    const service = req.app.locals.adminPersistentSessions?.service;
    if (!service) return fail(res, 'STAFF_SESSION_UNAVAILABLE');
    const controller = new AbortController();
    const abort = () => controller.abort();
    res.once('close', abort);
    try {
      await handler(req, res, service, controller.signal);
    } catch {
      if (!res.destroyed && !res.headersSent) fail(res, 'STAFF_SESSION_UNAVAILABLE');
    } finally {
      res.removeListener('close', abort);
    }
  };
}

function issue(res, result, message) {
  if (res.destroyed) return;
  if (result.error) return fail(res, result.error);
  if (result.replacedTab) res.clearCookie(cookiePrefix + result.replacedTab, cookieOptions);
  res.cookie(result.data.sessionRef ? BROWSER_COOKIE : cookiePrefix + result.data.tabSelector, result.raw, cookieOptions);
  return res.json(apiResponse(true, message, result.data));
}

function createLogin(login, portal) {
  return withSessionService(async (req, res, service, signal) => {
    const { cookie, mayAdd, sessionRef } = req.adminSessionRequest;
    const config = { ...req.app.locals.staffAuthorization, identityRepository: {
      findStaffCredentials: (email, role) => service.findStaffCredentials(email, role, signal),
    } };
    const result = await login(matchedData(req, { locations: ['body'] }), portal, config,
      principal => service.login(principal, cookie, mayAdd, signal, sessionRef));
    if (!result) return fail(res, 'STAFF_LOGIN_INVALID');
    return issue(res, result, 'Staff login successful');
  });
}

const refresh = withSessionService(async (req, res, service, signal) => {
  const { cookie, sessionRef } = req.adminSessionRequest;
  if (!cookie) return fail(res, 'STAFF_SESSION_INVALID');
  return issue(res, await service.refresh(cookie, signal, sessionRef), 'Staff session refreshed');
});

const status = withSessionService(async (req, res, service, signal) => {
  const { cookie, sessionRef } = req.adminSessionRequest;
  const session = cookie && await service.status(cookie, signal);
  if (!session) return fail(res, 'STAFF_SESSION_INVALID');
  if (sessionRef && sessionRef !== session.id) return fail(res, 'STAFF_SESSION_MISMATCH');
  if (req.app.locals.adminPersistentSessions.protocol === BROWSER_PROTOCOL) {
    return res.json(apiResponse(true, 'Staff session retrieved', browserSessionTiming(session)));
  }
  return res.status(204).end();
});

const identity = withSessionService(async (req, res, service, signal) => {
  const profile = await service.identity(req.staffSession, signal);
  if (!profile) return fail(res, 'STAFF_SESSION_INVALID');
  const permissions = profile.role === 'ADMIN' ? undefined : req.adminPermissions;
  return res.json(apiResponse(true, 'Staff identity retrieved',
    permissions ? { ...profile, permissions: [...permissions] } : profile));
});

const activity = withSessionService(async (req, res, service, signal) => {
  const shared = req.app.locals.adminPersistentSessions.protocol === BROWSER_PROTOCOL;
  const { sessionRef, tabSelector } = req.adminSessionRequest;
  if (!req.is('application/json') || Object.keys(req.body ?? {}).length !== 1
    || !['foreground', 'continue'].includes(req.body?.kind)
    || (!shared && tabSelector !== req.staffSession.tabSelector)) return fail(res, 'STAFF_REQUEST_INVALID');
  if (shared && sessionRef && sessionRef !== req.staffSession.id) return fail(res, 'STAFF_SESSION_MISMATCH');
  const result = await service.activity(req.staffSession, signal, req.body.kind);
  if (!result) return fail(res, 'STAFF_SESSION_INVALID');
  if (shared) return res.json(apiResponse(true, 'Staff session activity checked',
    { ...browserSessionTiming(result), extended: result.extended }));
  return res.json(apiResponse(true, 'Staff session activity recorded',
    { idleExpiresAt: result.idle_expires_at, serverTime: result.now }));
});

const logout = withSessionService(async (req, res, service, signal) => {
  const { cookie, tabSelector, sessionRef } = req.adminSessionRequest;
  const result = await service.logout(req.staffSession, cookie, sessionRef ?? tabSelector, signal);
  if (result.error) return fail(res, result.error);
  if (res.destroyed) return;
  if (result.clearCookie) res.clearCookie(BROWSER_COOKIE, cookieOptions);
  else if (result.tabSelector) res.clearCookie(cookiePrefix + result.tabSelector, cookieOptions);
  return res.status(204).end();
});

const authorizeLogout = authorize => (req, res, next) =>
  staffBearerToken(req) === undefined ? next() : authorize(req, res, next);

module.exports = { browserRequest, rejectSharedProtocol, noBody, createLogin, refresh, status, identity, activity, logout, authorizeLogout };
