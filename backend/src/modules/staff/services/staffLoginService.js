const { randomUUID } = require('node:crypto');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { matchesRole } = require('./adminPolicy');
const { cafeCredentialBinding } = require('./cafeCredentialBinding');
const { isUuid, ISSUER, PURPOSE, MAX_TOKEN_LIFETIME } = require('./sessionVerification');

// Public timing fixture. It is never associated with an account or accepted as a credential.
const DUMMY_HASH = '$2b$10$STsWcB9fxGMPy5TbZ9xg8OYPUI4MI7daYIHWY3NHnapPDZ/yUALoy';
const BCRYPT_HASH = /^\$2[aby]\$(?:0[4-9]|[12]\d|3[01])\$[./A-Za-z0-9]{53}$/;
const MAX_CONCURRENT_LOGINS = 4;

function createStaffLoginService() {
  let inProgress = 0;
  return async ({ email, password }, { audience, role }, config, issueAdminSession) => {
    const { signingKey, identityRepository } = config ?? {};
    if (!Buffer.isBuffer(signingKey) || signingKey.length < 32 || inProgress >= MAX_CONCURRENT_LOGINS) {
      throw new Error('Staff login unavailable');
    }

    inProgress++;
    try {
      const identity = await identityRepository.findStaffCredentials(email, role);
      const usableHash = typeof identity?.password_hash === 'string' && BCRYPT_HASH.test(identity.password_hash);
      const matched = await bcrypt.compare(password, usableHash ? identity.password_hash : DUMMY_HASH);
      if (!usableHash || !matched) return null;
      if (!isUuid(identity.id)) throw new Error('Invalid staff identity');

      const id = identity.id.toLowerCase();
      const actualRole = identity.role;
      if (!matchesRole(role, actualRole)) return null;
      if (issueAdminSession) {
        return await issueAdminSession({ userId: id, role: actualRole, matchedPasswordHash: identity.password_hash });
      }
      const currentIdentity = await identityRepository.findEligibleStaff(id);
      if (currentIdentity?.role !== actualRole) return null;
      const cafe = actualRole === 'CAFE_STAFF';
      if (cafe && currentIdentity.password_hash !== identity.password_hash) return null;
      const managed = ['SUPER_ADMIN', 'SYSTEM_ADMIN'].includes(actualRole);
      const access = managed && await identityRepository.findAdminAccess(id, actualRole,
        { matchedPasswordHash: identity.password_hash });
      if (managed && !access) return null;
      const user = { id, userType: 'STAFF', role: actualRole };
      const iat = Math.floor(Date.now() / 1000);
      const tokenId = randomUUID();
      const accessToken = jwt.sign({
        userId: id, userType: user.userType, role: actualRole, purpose: PURPOSE, iat,
        ...(access && { authVersion: access.authVersion }),
        ...(cafe && { credentialBinding: cafeCredentialBinding(signingKey, tokenId, identity.password_hash) }),
      }, signingKey, {
        algorithm: 'HS256', issuer: ISSUER, audience, subject: id, jwtid: tokenId, expiresIn: MAX_TOKEN_LIFETIME,
      });
      return { accessToken, tokenType: 'Bearer', expiresIn: MAX_TOKEN_LIFETIME, user };
    } finally {
      inProgress--;
    }
  };
}

module.exports = { createStaffLoginService };
