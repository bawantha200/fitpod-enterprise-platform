const adminRoles = Object.freeze(['ADMIN', 'SUPER_ADMIN', 'SYSTEM_ADMIN']);
const grants = require('../../../../database/catalogues/admin-rbac.phase-02.json');
const technicalPermissions = new Set(grants.SYSTEM_ADMIN);
const fullPermissions = new Set(grants.SUPER_ADMIN);

function matchesRole(expected, actual) {
  return Array.isArray(expected) ? expected.includes(actual) : expected === actual;
}

module.exports = { adminRoles, technicalPermissions, fullPermissions, matchesRole };
