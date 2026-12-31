import {
  Bell,
  Bot,
  CalendarDays,
  ChartNoAxesCombined,
  ClipboardList,
  Coffee,
  CreditCard,
  Dumbbell,
  LayoutDashboard,
  Megaphone,
  Package,
  PanelsTopLeft,
  ScrollText,
  Settings,
  ShieldCheck,
  ShoppingBag,
  SlidersHorizontal,
  Tags,
  UserRoundCog,
  Users,
  Wallet,
} from 'lucide-react';

export const BOOKING_CALENDAR_HASH = '#booking-calendar-title';
export const ADMIN_WORKSPACE_KEY = 'fitpod.admin.workspace';

export const adminWorkspaces = {
  gym: {
    label: 'Gym',
    icon: Dumbbell,
    dashboard: '/admin/dashboard',
    menu: [
      { label: 'Gym Dashboard', path: '/admin/dashboard', icon: LayoutDashboard },
      { label: 'Booking Management', path: '/admin/bookings', icon: CalendarDays },
      { label: 'Pod Management', path: '/admin/pods', icon: Dumbbell },
      { label: 'Access Management', path: '/admin/access-logs', icon: ClipboardList },
      { label: 'Booking Pricing', path: '/admin/pricing', icon: Tags },
      { label: 'Booking Settings', path: '/admin/booking-rules', icon: SlidersHorizontal },
      { label: 'Gym Reports', path: '/admin/reports', icon: ChartNoAxesCombined, end: true },
    ],
  },
  cafe: {
    label: 'Café',
    icon: Coffee,
    dashboard: '/admin/cafe/dashboard',
    menu: [
      { label: 'Café Dashboard', path: '/admin/cafe/dashboard', icon: LayoutDashboard },
      { label: 'Menu Management', path: '/admin/cafe/menu', icon: Coffee },
      { label: 'Category Management', path: '/admin/cafe/categories', icon: Tags },
      { label: 'Order Management', path: '/admin/orders', icon: ShoppingBag },
      { label: 'Promotions & Notifications', path: '/admin/promotions', icon: Megaphone },
      { label: 'Inventory Monitoring', path: '/admin/inventory', icon: Package },
      { label: 'Café Reports', path: '/admin/reports/cafe', icon: ChartNoAxesCombined },
    ],
  },
};

export const commonAdminMenu = [
  { label: 'User Management', path: '/admin/users', icon: Users },
  { label: 'Staff Management', path: '/admin/staff', icon: UserRoundCog },
  { label: 'Administrator Accounts', path: '/admin/administrator-accounts', icon: ShieldCheck },
  { label: 'Roles & Permissions', path: '/admin/roles', icon: ShieldCheck },
  { label: 'Payments & Refunds', path: '/admin/payments', icon: CreditCard },
  { label: 'Wallet Management', path: '/admin/wallets', icon: Wallet },
  { label: 'Profit & Loss', path: '/admin/profit-loss', icon: ChartNoAxesCombined },
  { label: 'Notifications', path: '/admin/notifications', icon: Bell },
  { label: 'Page Settings', path: '/admin/page-settings', icon: PanelsTopLeft },
  { label: 'Chatbot Management', path: '/admin/chatbot', icon: Bot },
  { label: 'Audit Logs', path: '/admin/audit-logs', icon: ScrollText },
  { label: 'System Settings', path: '/admin/settings', icon: Settings },
];

const workspaceEntries = Object.entries(adminWorkspaces).flatMap(([workspace, { menu }]) =>
  menu.map(item => ({ ...item, workspace })));
const navigation = [
  ...workspaceEntries, ...commonAdminMenu,
  { label: 'Website Management', path: '/admin/website' },
];

export function findAdminNavItem(pathname, hash = '') {
  const path = pathname.toLowerCase().replace(/\/+$/, '');
  return navigation.find(item => item.path === path + hash)
    ?? navigation.find(item => item.path === path)
    ?? navigation.find(item => !item.end && path.startsWith(item.path + '/'));
}

function validWorkspace(workspace) {
  return workspace === 'gym' || workspace === 'cafe';
}

export function resolveAdminWorkspace(pathname, historyWorkspace, savedWorkspace) {
  const path = pathname.toLowerCase().replace(/\/+$/, '');
  return findAdminNavItem(path)?.workspace
    ?? (path === '/admin/cafe' || path.startsWith('/admin/cafe/') ? 'cafe' : undefined)
    ?? (validWorkspace(historyWorkspace) ? historyWorkspace : undefined)
    ?? (validWorkspace(savedWorkspace) ? savedWorkspace : 'gym');
}

export function readAdminWorkspace() {
  try {
    return window.sessionStorage.getItem(ADMIN_WORKSPACE_KEY);
  } catch {
    return null;
  }
}

export function rememberAdminWorkspace(workspace) {
  try {
    if (workspace === 'cafe') window.sessionStorage.setItem(ADMIN_WORKSPACE_KEY, workspace);
    else window.sessionStorage.removeItem(ADMIN_WORKSPACE_KEY);
  } catch {
    // The current route and history state still work without browser storage.
  }
}
