const { assertStaffIdentity } = require('../repositories/staffIdentityRepository');
const { staffBearerToken, verifyStaffSession, readStaffJwtClock } = require('../services/sessionVerification');
const { createStaffAuthorizationDeadline, responseFinished } = require('../services/staffAuthorizationDeadline');
const { apiResponse } = require('../utils/apiResponse');

function deny(res, status, code, message) {
  res.set('Cache-Control', 'no-store');
  if (status === 401) res.set('WWW-Authenticate', 'Bearer');
  return res.status(status).json(apiResponse(false, message, { code }));
}

function createStaffAuthorization(audience, role) {
  return async function requireStaffAuthorization(req, res, next) {
    delete req.user;
    let deadline;
    let principal;
    try {
      // Only trusted Express composition may supply these dependencies.
      const { signingKey, revocationRepository, identityRepository, now, deadlines, monotonicNow } = req.app?.locals?.staffAuthorization || {};
      deadline = createStaffAuthorizationDeadline(res, deadlines, monotonicNow);
      deadline.check();
      const token = staffBearerToken(req);
      deadline.check();
      if (token === undefined) return deny(res, 401, 'STAFF_AUTH_REQUIRED', 'Staff authentication required');
      if (token === null) return deny(res, 401, 'STAFF_AUTH_INVALID', 'Invalid staff credentials');

      const session = await verifyStaffSession(token, { audience, role, signingKey, revocationRepository, now, deadline });
      deadline.check();
      if (session) {
        const identity = await deadline.run('identityMs', context => identityRepository.findEligibleStaff(session.userId, context));
        if (identity !== null) {
          assertStaffIdentity(identity, session.userId);
          if (identity.role === session.role && identity.role === role) {
            principal = { id: identity.id, userId: identity.id, userType: identity.user_type, role: identity.role };
          }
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
    return next();
  };
}

module.exports = { createStaffAuthorization };
