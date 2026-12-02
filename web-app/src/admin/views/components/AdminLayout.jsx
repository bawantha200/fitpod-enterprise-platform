
import {
  NavLink,
  Outlet,
  useLocation,
} from 'react-router-dom';

import {
  Bell,
  LogOut,
  LayoutDashboard,
  CalendarDays,
  Dumbbell,
  Users,
  Coffee,
  Package,
  ShoppingBag,
  CreditCard,
  Wallet,
  ClipboardList,
  Megaphone,
  ChartNoAxesCombined,
  ScrollText,
  Settings,
  PanelLeftClose,
} from 'lucide-react';

import { adminMenu } from '../../models/adminMenu';

// Temporary user details
const currentUser = {
  name: 'Amaya Fernando',
  initials: 'AF',
  role: 'admin',
  roleLabel: 'Administrator',
};

// Menu icons
const menuIcons = {
  Dashboard: LayoutDashboard,
  'Booking Management': CalendarDays,
  'Pod Management': Dumbbell,
  'User Management': Users,
  'Cafe Management': Coffee,
  'Inventory Management': Package,
  'Orders Management': ShoppingBag,
  'Payments & Refunds': CreditCard,
  'Wallet Management': Wallet,
  'Smart Access Logs': ClipboardList,
  'Promotions & Banners': Megaphone,
  'Analytics & Reports': ChartNoAxesCombined,
  'Audit Logs': ScrollText,
  'System Settings': Settings,
};

function AdminLayout() {
  const { pathname } = useLocation();

  const visibleMenu = adminMenu.filter((item) =>
    item.roles.includes(currentUser.role)
  );

  const currentPage = adminMenu.find(
    (item) =>
      pathname === item.path ||
      pathname.startsWith(item.path + '/')
  );

  const today = new Date().toLocaleDateString('en-GB', {
    weekday: 'long',
    day: '2-digit',
    month: 'long',
    year: 'numeric',
  });

  return (
    <div className="flex min-h-screen bg-black text-white">

      {/* SIDEBAR */}
      <aside className="sticky top-0 flex h-screen w-56 shrink-0 flex-col border-r border-[#303030] bg-[#101010] px-4 py-5">

        {/* Logo */}
        <div className="mb-7 flex items-center justify-between px-1">

          <div className="flex items-center gap-2">
            <div className="grid h-[30px] w-[30px] place-items-center rounded-lg bg-[#B6FF00] text-black font-black">
              F
            </div>

            <span className="text-xl font-extrabold">
              FitPod
            </span>
          </div>

          <PanelLeftClose
            size={16}
            className="text-[#A0A0A0]"
          />

        </div>

        {/* Workspace */}
        <div className="mb-6 px-1">
          <p className="text-[10px] font-semibold uppercase tracking-wide text-[#A0A0A0]">
            Operations workspace
          </p>

          <p className="mt-1 text-[10px] text-[#A0A0A0]">
            Colombo · Demo workspace
          </p>
        </div>

        {/* Navigation */}
        <nav className="flex-1 space-y-1 overflow-y-auto">

          {visibleMenu.map((item) => {
            const Icon =
              menuIcons[item.label] || LayoutDashboard;

            return (
              <NavLink
                key={item.path}
                to={item.path}
                className={({ isActive }) =>
                  `relative flex items-center gap-3 rounded-md px-2 py-2.5 text-[11px] transition-colors ${
                    isActive
                      ? 'bg-[#191919] text-[#B6FF00] font-semibold before:absolute before:left-[-16px] before:top-1 before:bottom-1 before:w-[3px] before:rounded-full before:bg-[#B6FF00]'
                      : 'text-[#A0A0A0] hover:bg-[#202020] hover:text-white'
                  }`
                }
              >
                <Icon size={14} />
                <span>{item.label}</span>
              </NavLink>
            );
          })}

        </nav>

        {/* Sidebar Footer */}
        <div className="mt-4 border-t border-[#303030] pt-4">

          <p className="mb-3 px-1 text-[10px] text-[#A0A0A0]">
            One pod. Your space.
          </p>

          <button
            type="button"
            className="flex w-full items-center gap-2 rounded-md px-2 py-2 text-xs text-[#A0A0A0] hover:text-white"
          >
            <LogOut size={15} />
            Logout
          </button>

        </div>

      </aside>

      {/* MAIN AREA */}
      <div className="flex min-w-0 flex-1 flex-col">

        {/* HEADER */}
        <header className="flex min-h-[60px] items-center justify-between border-b border-[#303030] px-5 md:px-7">

          {/* Page title */}
          <div>
            <h1 className="text-sm font-medium">
              {currentPage
                ? currentPage.label
                : 'Admin'}
            </h1>

            <p className="text-[10px] text-[#A0A0A0]">
              {today}
            </p>
          </div>

          {/* Header right side */}
          <div className="flex items-center gap-3 md:gap-4">

            <span className="rounded-md bg-[#202020] px-2 py-1 text-[10px] font-semibold text-[#A0A0A0]">
              ● DEMO
            </span>

            <button
              type="button"
              aria-label="Notifications"
              className="text-[#A0A0A0] hover:text-white"
            >
              <Bell size={17} />
            </button>

            <div className="flex items-center gap-2">

              <span className="grid h-8 w-8 place-items-center rounded-full bg-[#202020] text-[10px] font-semibold">
                {currentUser.initials}
              </span>

              <div className="hidden sm:block">
                <p className="text-[11px] font-semibold">
                  {currentUser.name}
                </p>

                <p className="text-[10px] text-[#A0A0A0]">
                  {currentUser.roleLabel}
                </p>
              </div>

            </div>

          </div>

        </header>

        {/* PAGE CONTENT */}
        <main className="min-w-0 flex-1 p-4 md:p-6">
          <Outlet />
        </main>

      </div>

    </div>
  );
}

export default AdminLayout;
