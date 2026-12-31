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

  const query = async (text, values) => {
    if (typeof text !== 'object') return pool.query(text, values);
    const { signal } = text;
    const abortError = () => signal?.reason || new Error('Staff authorization query interrupted');
    let client;
    let released = false;
    let cancelled = false;
    let onAbort;
    const interrupted = new Promise((resolve, reject) => {
      onAbort = () => {
        cancelled = true;
        if (client && !released) {
          released = true;
          client.release(true);
        }
        reject(abortError());
      };
      signal?.addEventListener('abort', onAbort, { once: true });
    });
    try {
      const acquired = pool.connect().then(value => {
        client = value;
        if (cancelled) {
          released = true;
          client.release(true);
          throw abortError();
        }
        return value;
      });
      acquired.catch(() => {});
      client = await Promise.race([acquired, interrupted]);
      const result = await Promise.race([client.query({ text: text.text, values: text.values }), interrupted]);
      client.release();
      released = true;
      return result;
    } finally {
      signal?.removeEventListener?.('abort', onAbort);
      if (client && !released) client.release(true);
    }
  };
  query.supportsAbort = Boolean(pool?.options);
  const repository = createStaffIdentityRepository(query);
  return { signingKey, revocationRepository: repository, identityRepository: repository };
}

module.exports = { createStaffAuthorizationConfig };
