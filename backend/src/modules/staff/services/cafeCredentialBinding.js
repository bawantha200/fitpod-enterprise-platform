const { createHmac, timingSafeEqual } = require('node:crypto');

function cafeCredentialBinding(key, tokenId, passwordHash) {
  return createHmac('sha256', key).update('fitpod-cafe-credential-v1\0')
    .update(tokenId + '\0' + passwordHash).digest('hex');
}

function matchesCafeCredential(key, session, passwordHash) {
  return typeof passwordHash === 'string' && timingSafeEqual(
    Buffer.from(session.credentialBinding, 'hex'),
    Buffer.from(cafeCredentialBinding(key, session.tokenId, passwordHash), 'hex'),
  );
}

module.exports = { cafeCredentialBinding, matchesCafeCredential };
