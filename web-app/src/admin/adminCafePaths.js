const legacyCafeAdminPaths = new Map([
  ['/cafe-portal/admin', '/admin/cafe/menu'],
  ['/cafe-portal/admin/menu', '/admin/cafe/menu'],
  ['/cafe-portal/admin/categories', '/admin/cafe/categories'],
  ['/cafe-portal/admin/orders', '/admin/orders'],
  ['/cafe-portal/admin/reports', '/admin/reports/cafe'],
]);

export function canonicalCafeAdminPath(pathname) {
  return legacyCafeAdminPaths.get(pathname.replace(/\/$/, ''));
}
