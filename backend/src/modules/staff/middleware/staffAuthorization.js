const { assertStaffIdentity } = require('../repositories/staffIdentityRepository');
const { staffBearerToken, verifyStaffSession, readStaffJwtClock } = require('../services/sessionVerification');
const { createStaffAuthorizationDeadline, responseFinished } = require('../services/staffAuthorizationDeadline');
const { apiResponse } = require('../../../shared/http/apiResponse');
const { BROWSER_AUDIENCE, BROWSER_PROTOCOL } = require('../config/adminSessionProtocol');

function deny(res, status, code, message) {
  res.set('Cache-Control', 'no-store');
  if (status === 401) res.set('WWW-Authenticate', 'Bearer');
  return res.status(status).json(apiResponse(false, message, { code }));
}

function createStaffAuthorization(audience, role) {
  return async function requireStaffAuthorization(req, res, next) {
    delete req.user;
    delete req.staffSession;
    let deadline;
    let principal;
    let session;
    let sessionBinding;
    try {
      // Only trusted Express composition may supply these dependencies.
      const { signingKey, revocationRepository, identityRepository, now, deadlines, monotonicNow } = req.app?.locals?.staffAuthorization || {};
      const persistent = audience === 'fitpod-admin' ? req.app?.locals?.adminPersistentSessions : undefined;
      if (persistent && !persistent.service) throw new Error('Admin sessions unavailable');
      deadline = createStaffAuthorizationDeadline(res, deadlines, monotonicNow);
      deadline.check();
      const token = staffBearerToken(req);
      deadline.check();
      if (token === undefined) return deny(res, 401, 'STAFF_AUTH_REQUIRED', 'Staff authentication required');
      if (token === null) return deny(res, 401, 'STAFF_AUTH_INVALID', 'Invalid staff credentials');

      const tokenAudience = persistent?.protocol === BROWSER_PROTOCOL ? BROWSER_AUDIENCE : audience;
      session = await verifyStaffSession(token, { audience: tokenAudience, role, signingKey,
        revocationRepository: persistent?.service ?? revocationRepository, now, deadline,
        requireSessionId: Boolean(persistent), rejectSessionId: audience === 'fitpod-admin' && !persistent });
      deadline.check();
      if (session) {
        const identity = await deadline.run('identityMs', context =>
          (persistent?.service ?? identityRepository).findEligibleStaff(session.userId, context));
        if (identity !== null) {
          assertStaffIdentity(identity, session.userId);
          if (identity.role === session.role && identity.role === role) {
            principal = { id: identity.id, userId: identity.id, userType: identity.user_type, role: identity.role };
          }
        }
        if (principal && persistent) {
          sessionBinding = await deadline.run('identityMs', ({ signal }) =>
            persistent.service.authorize(session.userId, session.id, session.exp, signal));
          if (!sessionBinding) return deny(res, 401, 'STAFF_AUTH_INVALID', 'Invalid staff credentials');
        }
      }
      const expired = session && readStaffJwtClock(now) >= session.exp;
      deadline.check();
      if (!session || expired) return deny(res, 401, 'STAFF_AUTH_INVALID', 'Invalid staff credentials');
      if (!principal) return deny(res, 403, 'STAFF_ACCESS_DENIED', 'Staff access denied');
    } catch {
      if (deadline?.disconnected || responseFinished(res)) return;
      return deny(res, 503, 'STAFF_AUTH_UNAVAILABLE', 'Staff authorization is temporarily unavailable');
    } finally {
      deadline?.dispose();
    }

    req.user = principal;
    req.staffSession = { tokenHash: session.tokenHash, expiresAt: session.exp };
    if (sessionBinding) {
      Object.assign(req.staffSession, { id: session.id, userId: session.userId, tabSelector: sessionBinding.tab_selector, exp: session.exp });
    }
    return next();
  };
}

module.exports = { createStaffAuthorization };
