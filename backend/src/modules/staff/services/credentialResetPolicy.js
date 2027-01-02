const reasons = Object.freeze(['Credential recovery', 'Suspected exposure']);

function canResetCredentials(actor, permissions) {
  return actor?.role === 'SUPER_ADMIN' && permissions?.has('admin.security.manage') === true;
}

function requireSuperAdminReset(req, res, next) {
  if (!canResetCredentials(req.user, req.adminPermissions)) {
    return res.status(403).json({ message: 'Super Admin credential reset access required.' });
  }
  return next();
}

function resetInput(body) {
  const { bodyWith, text, reject } = require('./staffManagementPolicy');
  bodyWith(body, ['version', 'reason']);
  if (!reasons.includes(body.reason)) reject(400, 'Select a credential reset reason.');
  return { version: text(body.version, 'record version', 1, 80), reason: body.reason };
}

module.exports = { canResetCredentials, requireSuperAdminReset, resetInput, reasons };
