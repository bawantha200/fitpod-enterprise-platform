// Admin policy is independent of operational Staff policy. Both currently
// have an explicitly approved minimum of eight characters.
const { bodyWith, reject } = require('./staffManagementPolicy');
const ADMIN_PASSWORD_MINIMUM = 8;

function passwordIssue(password, confirmation) {
  if (typeof password !== 'string' || [...password.trim()].length < ADMIN_PASSWORD_MINIMUM || Buffer.byteLength(password) > 72
    || /^(.+?)\1+$/su.test(password) || /[\p{Cc}\p{Cf}]/u.test(password) || password !== confirmation) {
    return `Use matching passwords with at least ${ADMIN_PASSWORD_MINIMUM} characters and at most 72 UTF-8 bytes.`;
  }
  return null;
}

function administratorSetupFields(body) {
  bodyWith(body, ['code', 'password', 'confirmation']);
  if (typeof body.code !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(body.code)) reject(400, 'Invalid or expired setup code.');
  const issue = passwordIssue(body.password, body.confirmation);
  if (issue) reject(400, issue);
  return { code: body.code, password: body.password };
}

function administratorPasswordChangeFields(body) {
  bodyWith(body, ['currentPassword', 'newPassword', 'confirmation']);
  const { currentPassword, newPassword, confirmation } = body;
  if (typeof currentPassword !== 'string' || !currentPassword || Buffer.byteLength(currentPassword) > 72) {
    reject(400, 'Enter your current password.');
  }
  const issue = passwordIssue(newPassword, confirmation);
  if (issue) reject(400, issue);
  if (currentPassword === newPassword) reject(400, 'Choose a different password.');
  return { currentPassword, newPassword };
}

module.exports = { ADMIN_PASSWORD_MINIMUM, passwordIssue, administratorSetupFields, administratorPasswordChangeFields };
