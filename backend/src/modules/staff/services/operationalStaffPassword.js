const { createHash } = require('node:crypto');

// Operational Staff only. See docs/operational-staff-passwords.md.
const minimum = 8;
const maximumBytes = 72;
const common = new Set([
  'password', 'password1', 'password123', 'password1234', 'passw0rd', 'p@ssw0rd',
  '12345678', '123456789', '1234567890', 'qwerty123', 'qwertyuiop', 'abcdefgh',
  'abc12345', 'letmein123', 'welcome123', 'admin123', 'iloveyou', 'fitpod123',
]);

function passwordIssue(password, confirmation) {
  if (typeof password !== 'string' || [...password.trim()].length < minimum
    || Buffer.byteLength(password) > maximumBytes || /[\p{Cc}\p{Cf}\p{Cs}]/u.test(password)) {
    return 'Use at least 8 characters and at most 72 UTF-8 bytes, without invisible control characters.';
  }
  if (password !== confirmation) return 'The new passwords do not match.';
  const comparable = password.trim().normalize('NFKC').toLowerCase();
  if (common.has(comparable) || /^(.+?)\1+$/su.test(comparable)) {
    return 'Choose a password without common words or repeated patterns.';
  }
  return null;
}

const compromisedMessage = 'This password has appeared in a data breach. Choose a different password.';

// Have I Been Pwned Pwned Passwords range API. Only the prefix leaves the server.
async function isCompromised(password) {
  const hash = createHash('sha1').update(password, 'utf8').digest('hex').toUpperCase();
  const response = await fetch('https://api.pwnedpasswords.com/range/' + hash.slice(0, 5), {
    headers: { 'Add-Padding': 'true', 'User-Agent': 'FitPod Staff Portal' },
    redirect: 'error',
    signal: AbortSignal.timeout(4000),
  });
  if (response.status !== 200) throw new Error('Password breach screening unavailable.');
  const entries = (await response.text()).trim().split(/\r?\n/);
  if (entries.some(entry => !/^[A-F0-9]{35}:[0-9]+$/.test(entry))) {
    throw new Error('Invalid password breach screening response.');
  }
  return entries.some(entry => entry.startsWith(hash.slice(5) + ':') && Number(entry.slice(36)) > 0);
}

module.exports = { maximumBytes, passwordIssue, isCompromised, compromisedMessage };
