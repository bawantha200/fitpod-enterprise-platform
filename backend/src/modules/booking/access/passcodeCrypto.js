const crypto = require('crypto');

const encryptionKey = () => {
  const secret = process.env.ACCESS_PASSCODE_ENCRYPTION_KEY || process.env.JWT_SECRET;
  if (!secret) throw new Error('Set ACCESS_PASSCODE_ENCRYPTION_KEY or JWT_SECRET on the backend.');
  return crypto.createHash('sha256').update(secret).digest();
};

const hashPasscode = (passcode) =>
  crypto.createHash('sha256').update(String(passcode)).digest('hex');

const encryptPasscode = (passcode) => {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', encryptionKey(), iv);
  const ciphertext = Buffer.concat([
    cipher.update(String(passcode), 'utf8'),
    cipher.final(),
  ]);
  return {
    ciphertext: ciphertext.toString('base64'),
    iv: iv.toString('base64'),
    authTag: cipher.getAuthTag().toString('base64'),
  };
};

const decryptPasscode = ({ ciphertext, iv, authTag }) => {
  if (!ciphertext || !iv || !authTag) return null;
  const decipher = crypto.createDecipheriv(
    'aes-256-gcm', encryptionKey(), Buffer.from(iv, 'base64')
  );
  decipher.setAuthTag(Buffer.from(authTag, 'base64'));
  return Buffer.concat([
    decipher.update(Buffer.from(ciphertext, 'base64')),
    decipher.final(),
  ]).toString('utf8');
};

module.exports = { hashPasscode, encryptPasscode, decryptPasscode };
