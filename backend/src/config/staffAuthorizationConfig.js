const { createHash } = require('node:crypto');
const { createStaffIdentityRepository } = require('../repositories/staffIdentityRepository');

// HS256 normalizes keys to a 64-byte HMAC block. Compare effective keys so
// appending zero bytes or supplying the equivalent digest cannot reuse a key.
function hmacKeyBlock(key) {
  const block = Buffer.alloc(64);
  const effectiveKey = key.length > block.length ? createHash('sha256').update(key).digest() : key;
  effectiveKey.copy(block);
  return block;
}

function createStaffAuthorizationConfig(pool, env = process.env) {
  const encodedKey = env.STAFF_JWT_SIGNING_KEY;
  if (encodedKey === undefined) return undefined;

  if (typeof encodedKey !== 'string' || !/^[A-Za-z0-9_-]+$/.test(encodedKey)) {
    throw new Error('STAFF_JWT_SIGNING_KEY must be canonical unpadded base64url.');
  }
  const signingKey = Buffer.from(encodedKey, 'base64url');
  if (signingKey.toString('base64url') !== encodedKey || signingKey.length < 32
    || signingKey.every(byte => byte === signingKey[0])) {
    throw new Error('STAFF_JWT_SIGNING_KEY must encode at least 32 random bytes.');
  }

  const generalKey = env.JWT_SECRET;
  if (typeof generalKey === 'string' && (encodedKey === generalKey
    || hmacKeyBlock(signingKey).equals(hmacKeyBlock(Buffer.from(generalKey, 'utf8'))))) {
    throw new Error('STAFF_JWT_SIGNING_KEY must be independent of JWT_SECRET.');
  }

  const repository = createStaffIdentityRepository((text, values) => pool.query(text, values));
  return { signingKey, revocationRepository: repository, identityRepository: repository };
}

module.exports = { createStaffAuthorizationConfig };
