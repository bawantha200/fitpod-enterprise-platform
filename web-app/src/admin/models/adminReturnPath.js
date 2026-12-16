export const DEFAULT_ADMIN_PATH = '/admin/dashboard';

export function safeAdminReturnPath(value) {
  if (typeof value !== 'string' || (!value.startsWith('/admin') && !value.startsWith('/cafe-portal/admin')) || value.includes('\\')
    || Array.from(value).some(character => character.charCodeAt(0) < 32 || character.charCodeAt(0) === 127)) {
    return DEFAULT_ADMIN_PATH;
  }
  const pathname = value.split(/[?#]/, 1)[0];
  const adminPath = /^\/admin(?:\/[A-Za-z0-9_-]+)*\/?$/.test(pathname)
    && !/^\/admin\/login(?:\/|$)/i.test(pathname);
  const cafeAdminPath = /^\/cafe-portal\/admin(?:\/(?:menu|categories|orders|reports))?\/?$/.test(pathname);
  if (!adminPath && !cafeAdminPath) return DEFAULT_ADMIN_PATH;
  return value;
}
