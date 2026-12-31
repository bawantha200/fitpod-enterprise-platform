const { createStaffAuthorization } = require('./staffAuthorization');
const { apiResponse } = require('../../../shared/http/apiResponse');
const { adminRoles } = require('../services/adminPolicy');

const requireAdminSession = createStaffAuthorization('fitpod-admin', adminRoles);

function requireAdminPermission(code) {
  return (req, res, next) => {
    if (req.adminPermissions?.has(code)) return next();
    return res.status(403).json(apiResponse(false, 'Staff access denied', { code: 'STAFF_ACCESS_DENIED' }));
  };
}

// Unclassified routes remain restricted to the full administrator.
const requireFullAccess = requireAdminPermission('admin.portal.full_access');
function requireAdminAuth(req, res, next) {
  return requireAdminSession(req, res, () => requireFullAccess(req, res, next));
}

module.exports = requireAdminAuth;
module.exports.requireAdminSession = requireAdminSession;
module.exports.requireAdminPermission = requireAdminPermission;
