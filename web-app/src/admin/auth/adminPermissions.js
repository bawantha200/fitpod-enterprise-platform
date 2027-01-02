const fullAccess = 'portal.full_access';

export function hasAdminPermission(user, permission) {
  // Legacy Admin deployments predate the effective-grant identity response.
  return Array.isArray(user?.permissions)
    ? user.permissions.includes('admin.' + permission)
    : user?.role === 'ADMIN';
}

const businessRoutes = {
  '/admin/bookings': ['bookings.read', 'bookings.export'],
  '/admin/availability': ['bookings.read', 'bookings.export'],
  '/admin/pods': ['pods.read', 'pods.update', 'pods.maintenance'],
  '/admin/pricing': ['pricing.read', 'pricing.update'],
  '/admin/booking-rules': ['booking_config.read', 'booking_config.update', 'booking_config.publish'],
  '/admin/users': ['users.read', 'users.manage'],
  '/admin/staff': ['staff_accounts.read', 'staff_accounts.manage', 'roles.read'],
  '/admin/roles': ['roles.read', 'roles.manage'],
  '/admin/promotions': ['promotions.read', 'promotions.update'],
  '/admin/notifications': ['promotions.read', 'promotions.update'],
  '/admin/page-settings': ['cms.read', 'cms.update', 'cms.publish'],
  '/admin/chatbot': ['chatbot.read', 'chatbot.update', 'chatbot.publish'],
  '/admin/audit-logs': ['audit_logs.read'],
  '/admin/cafe': ['cafe_menu.read', 'cafe_menu.create', 'cafe_menu.update', 'cafe_menu.remove', 'cafe_menu.set_availability'],
  '/admin/cafe/menu': ['cafe_menu.read', 'cafe_menu.create', 'cafe_menu.update', 'cafe_menu.remove', 'cafe_menu.set_availability'],
  '/admin/cafe/categories': ['cafe_categories.read', 'cafe_categories.create', 'cafe_categories.update', 'cafe_categories.remove', 'cafe_categories.set_active'],
  '/admin/orders': ['cafe_orders.read'],
  '/admin/reports/cafe': ['cafe_sales.read'],
  '/admin/payments': ['payments.read'],
  '/admin/wallets': ['wallets.read'],
  '/admin/profit-loss': ['cafe_sales.read'],
  '/admin/settings': ['system.manage'],
};

export function normalizeAdminPath(pathname) {
  try { return decodeURI(pathname).toLowerCase().replace(/\/+$/, ''); }
  catch { return ''; }
}

export function canOpenAdminPath(user, pathname) {
  const path = normalizeAdminPath(pathname);
  if (!path) return false;
  if (!hasAdminPermission(user, 'portal.access')) return false;
  if (path === '/admin/administrator-accounts' || path.startsWith('/admin/administrator-accounts/')) {
    return user?.role === 'SUPER_ADMIN' && hasAdminPermission(user, fullAccess)
      && hasAdminPermission(user, 'admin_membership.manage')
      && (!(path === '/admin/administrator-accounts/approvals' || path.startsWith('/admin/administrator-accounts/approvals/'))
        || hasAdminPermission(user, 'security.manage'));
  }
  if (['/admin', '/admin/dashboard', '/admin/cafe/dashboard', '/admin/profile'].includes(path)) return true;
  return hasAdminPermission(user, fullAccess)
    && (businessRoutes[path] ?? []).every(permission => hasAdminPermission(user, permission));
}

export function canOpenBusinessDashboard(user, workspace) {
  const reads = workspace === 'cafe' ? ['cafe_menu.read', 'cafe_categories.read'] : ['bookings.read'];
  return [fullAccess, ...reads].every(permission => hasAdminPermission(user, permission));
}
