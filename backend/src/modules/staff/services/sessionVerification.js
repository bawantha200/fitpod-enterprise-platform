const { createHash } = require('node:crypto');
const jwt = require('jsonwebtoken');
const { isStrictJwtObject } = require('./strictJwtJson');

const { matchesRole } = require('./adminPolicy');

const MAX_TOKEN_LENGTH = 4096;
const MAX_TOKEN_LIFETIME = 900;
const MAX_TOKEN_ID_LENGTH = 128;
const ISSUER = 'fitpod';
const PURPOSE = 'staff-access';

function isUuid(value) {
  return typeof value === 'string' && value.length === 36
    && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(value);
}

function staffBearerToken(req) {
  // Node can discard duplicate Authorization fields in req.headers. Inspect the
  // original field names as well, including when an upstream field was empty.
  const rawHeaders = req.rawHeaders || [];
  let authorizationCount = 0;
  for (let index = 0; index < rawHeaders.length; index += 2) {
    if (rawHeaders[index].toLowerCase() === 'authorization') authorizationCount++;
  }
  const distinct = req.headersDistinct?.authorization;
  if (authorizationCount > 1 || (distinct && distinct.length !== 1)) return null;

  const header = req.headers?.authorization;
  if (header === undefined) return authorizationCount || distinct ? null : undefined;
  if (typeof header !== 'string' || header.length > MAX_TOKEN_LENGTH + 7) return null;

  // One ASCII space separates the scheme from three canonical base64url parts.
  const match = /^Bearer ([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)$/i.exec(header);
  if (!match || match[0] !== header) return null;
  const token = match[1];
  const parts = token.split('.');
  const decoded = parts.map(part => Buffer.from(part, 'base64url'));
  if (!decoded.every((part, index) => part.toString('base64url') === parts[index])) return null;
  // Parsing here can reject a representation, but only jwt.verify authenticates it.
  return isStrictJwtObject(decoded[0]) && isStrictJwtObject(decoded[1]) ? token : null;
}

function validClaims(claims, audience, role, now) {
  if (!claims || typeof claims !== 'object' || Array.isArray(claims)) return false;
  const { userId, userType, iss, aud, purpose, jti, iat, exp, nbf } = claims;
  return isUuid(userId) && userType === 'STAFF' && matchesRole(role, claims.role)
    && iss === ISSUER && aud === audience && purpose === PURPOSE
    && typeof jti === 'string' && jti.length > 0 && jti.length <= MAX_TOKEN_ID_LENGTH
    && !/[^A-Za-z0-9_-]/.test(jti)
    && Number.isSafeInteger(iat) && iat >= 0 && iat <= now
    && Number.isSafeInteger(exp) && exp > now && exp > iat && exp - iat <= MAX_TOKEN_LIFETIME
    && (nbf === undefined || (Number.isSafeInteger(nbf) && nbf >= 0 && nbf <= now));
}

function readStaffJwtClock(now = () => Math.floor(Date.now() / 1000)) {
  if (typeof now !== 'function') throw new Error('Invalid staff verifier clock');
  const value = now();
  if (!Number.isSafeInteger(value) || value <= 0) throw new Error('Invalid staff verifier clock');
  return value;
}

async function verifyStaffSession(token, { audience, role, signingKey, revocationRepository, now, deadline,
  requireSessionId, rejectSessionId }) {
  // The composition supplies a dedicated random key as bytes. No env or key lookup.
  if (!Buffer.isBuffer(signingKey) || signingKey.length < 32) {
    throw new Error('Invalid staff verifier configuration');
  }
  const clockTimestamp = readStaffJwtClock(now);

  let claims;
  try {
    claims = jwt.verify(token, signingKey, {
      algorithms: ['HS256'],
      issuer: ISSUER,
      audience,
      clockTimestamp,
      clockTolerance: 0,
    });
  } catch (error) {
    if (error instanceof jwt.JsonWebTokenError || error instanceof jwt.NotBeforeError
      || error instanceof jwt.TokenExpiredError || error instanceof SyntaxError) return null;
    throw error;
  }
  if (!validClaims(claims, audience, role, clockTimestamp)) return null;
  if (claims.role === 'CAFE_STAFF'
    && (typeof claims.credentialBinding !== 'string' || !/^[a-f0-9]{64}$/.test(claims.credentialBinding))) return null;
  if (claims.role !== 'ADMIN' && claims.role !== 'CAFE_STAFF' && !requireSessionId && !isUuid(claims.authVersion)) return null;
  if (requireSessionId && !isUuid(claims.sid)) return null;
  if (rejectSessionId && Object.hasOwn(claims, 'sid')) return null;

  const tokenHash = createHash('sha256').update(token).digest('hex');
  const revoked = await deadline.run('revocationMs', context => revocationRepository.isRevoked(tokenHash, context));
  if (typeof revoked !== 'boolean') throw new Error('Invalid staff revocation result');
  if (revoked) return null;
  const session = { userId: claims.userId.toLowerCase(), role: claims.role, exp: claims.exp, tokenHash };
  if (claims.role === 'CAFE_STAFF') {
    session.credentialBinding = claims.credentialBinding;
    session.tokenId = claims.jti;
  }
  if (claims.authVersion) session.authVersion = claims.authVersion;
  if (requireSessionId) session.id = claims.sid.toLowerCase();
  return session;
}

module.exports = {
  isUuid, staffBearerToken, verifyStaffSession, readStaffJwtClock, ISSUER, PURPOSE, MAX_TOKEN_LIFETIME,
};
