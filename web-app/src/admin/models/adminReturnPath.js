export const DEFAULT_ADMIN_PATH = '/admin/dashboard';

export function safeAdminReturnPath(value) {
  if (typeof value !== 'string' || !value.startsWith('/admin') || value.includes('\\')
    || Array.from(value).some(character => character.charCodeAt(0) < 32 || character.charCodeAt(0) === 127)) {
    return DEFAULT_ADMIN_PATH;
  }
  const pathname = value.split(/[?#]/, 1)[0];
  if (!/^\/admin(?:\/[A-Za-z0-9_-]+)*\/?$/.test(pathname)
    || /^\/admin\/login(?:\/|$)/i.test(pathname)) return DEFAULT_ADMIN_PATH;
  return value;
}
