export const passwordGuidance = 'Use at least 8 characters and at most 72 UTF-8 bytes.';
export const passwordByteLength = value => new TextEncoder().encode(value).length;

// Mirror the server's local checks. The server also screens for breached passwords.
const common = new Set([
  'password', 'password1', 'password123', 'password1234', 'passw0rd', 'p@ssw0rd',
  '12345678', '123456789', '1234567890', 'qwerty123', 'qwertyuiop', 'abcdefgh',
  'abc12345', 'letmein123', 'welcome123', 'admin123', 'iloveyou', 'fitpod123',
]);

export function passwordIssue(password, confirmation) {
  if (typeof password !== 'string' || [...password.trim()].length < 8
    || passwordByteLength(password) > 72 || /[\p{Cc}\p{Cf}\p{Cs}]/u.test(password)) {
    return 'Use at least 8 characters and at most 72 UTF-8 bytes, without invisible control characters.';
  }
  if (password !== confirmation) return 'The new passwords do not match.';
  const comparable = password.trim().normalize('NFKC').toLowerCase();
  if (common.has(comparable) || /^(.+?)\1+$/su.test(comparable)) {
    return 'Choose a password without common words or repeated patterns.';
  }
  return null;
}
