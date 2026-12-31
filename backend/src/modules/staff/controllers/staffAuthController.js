const { matchedData } = require('express-validator');
const { apiResponse } = require('../../../shared/http/apiResponse');

function createStaffLoginHandler(login, portal) {
  return async (req, res) => {
    try {
      const result = await login(matchedData(req, { locations: ['body'] }), portal, req.app.locals.staffAuthorization);
      if (!result) return res.status(401).json(apiResponse(false, 'Invalid staff credentials', { code: 'STAFF_LOGIN_INVALID' }));
      return res.json(apiResponse(true, 'Staff login successful', result));
    } catch {
      return res.status(503).json(apiResponse(false, 'Staff login is temporarily unavailable', { code: 'STAFF_LOGIN_UNAVAILABLE' }));
    }
  };
}

function sessionError(res) {
  return res.status(503).json(apiResponse(false, 'Staff session is temporarily unavailable', { code: 'STAFF_SESSION_UNAVAILABLE' }));
}

async function getStaffIdentity(req, res) {
  try {
    const { identityRepository } = req.app.locals.staffAuthorization;
    const identity = await identityRepository.findPortalIdentity(req.user.id, req.user.role);
    if (!identity) return res.status(403).json(apiResponse(false, 'Staff access denied', { code: 'STAFF_ACCESS_DENIED' }));
    const permissions = identity.role === 'ADMIN' ? undefined : req.adminPermissions;
    return res.json(apiResponse(true, 'Staff identity retrieved',
      permissions ? { ...identity, permissions: [...permissions] } : identity));
  } catch {
    return sessionError(res);
  }
}

async function logoutStaff(req, res) {
  if (req.headers['transfer-encoding'] || Number(req.headers['content-length'] || 0) !== 0) {
    return res.status(400).json(apiResponse(false, 'Staff logout does not accept a request body', null));
  }
  try {
    await req.app.locals.staffAuthorization.revocationRepository.revoke(req.staffSession);
    return res.json(apiResponse(true, 'Staff logout successful', null));
  } catch {
    return sessionError(res);
  }
}

module.exports = { createStaffLoginHandler, getStaffIdentity, logoutStaff };
