import { useEffect, useState } from 'react';
import { NavLink, Outlet, useLocation } from 'react-router-dom';
import {
  Bell, LogOut, LayoutDashboard, CalendarDays, Dumbbell, Users, Coffee, Package,
  ShoppingBag, CreditCard, Wallet, ClipboardList, Megaphone, ChartNoAxesCombined,
  ScrollText, Settings, PanelLeftClose, Menu, X,
} from 'lucide-react';
import { adminMenu } from '../../models/adminMenu';
import { BOOKING_TIME_ZONE } from '../../models/bookingDates';
import { useAdminSession } from '../../viewmodels/adminSessionContext';
import AdminDialog from './AdminDialog';
import './adminLayout.css';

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
const visibleMenu = adminMenu.filter(({ roles }) => roles.includes('admin'));
const iconButton = 'grid size-11 shrink-0 place-items-center rounded-lg text-adm-muted hover:bg-adm-chip hover:text-white focus-visible:outline-2 focus-visible:outline-adm-lime';

function Sidebar({ user, onLogout, onClose }) {
  const drawer = Boolean(onClose);
  return (
    <>
      <div className="mb-7 flex items-center justify-between px-1">
        <div className="flex items-center gap-2">
          <div className="grid size-[30px] place-items-center rounded-lg bg-adm-lime font-black text-black">F</div>
          <span className="text-xl font-extrabold">FitPod</span>
        </div>
        {drawer ? (
          <button data-dialog-focus type="button" aria-label="Close admin navigation" onClick={onClose} className={iconButton}>
            <X aria-hidden="true" size={20} />
          </button>
        ) : <PanelLeftClose aria-hidden="true" size={16} className="text-adm-muted" />}
      </div>
      <div className="mb-6 px-1">
        <p id={drawer ? 'admin-drawer-title' : undefined} className="text-[10px] font-semibold uppercase tracking-wide text-adm-muted">Operations workspace</p>
        <p className="mt-1 text-[10px] text-adm-muted">Colombo</p>
        {drawer && <p className="mt-3 wrap-anywhere text-xs text-adm-muted">{user.name} · {user.role}</p>}
      </div>
      <nav aria-label="Admin navigation" className="min-h-0 flex-1 space-y-1 overflow-y-auto overscroll-contain">
        {visibleMenu.map(({ label, path }) => {
          const Icon = menuIcons[label] || LayoutDashboard;
          return (
            <NavLink
              key={path} to={path} onClick={onClose}
              className={({ isActive }) =>
                'relative flex items-center gap-3 rounded-md px-2 py-2.5 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-adm-lime ' +
                (drawer ? 'min-h-11 text-sm ' : 'text-[11px] ') +
                (isActive
                  ? 'bg-[#191919] font-semibold text-adm-lime ' + (drawer ? 'border-l-[3px] border-adm-lime' : 'before:absolute before:left-[-16px] before:top-1 before:bottom-1 before:w-[3px] before:rounded-full before:bg-adm-lime')
                  : 'text-adm-muted hover:bg-adm-chip hover:text-white')
              }
            >
              <Icon aria-hidden="true" size={14} className="shrink-0" />
              <span>{label}</span>
            </NavLink>
          );
        })}
      </nav>
      <div className="mt-4 border-t border-adm-line pt-4">
        <p className="mb-3 px-1 text-[10px] text-adm-muted">One pod. Your space.</p>
        <button type="button" onClick={onLogout} className="flex min-h-11 w-full items-center gap-2 rounded-md px-2 py-2 text-xs text-adm-muted hover:text-white focus-visible:outline-2 focus-visible:outline-adm-lime">
          <LogOut aria-hidden="true" size={15} /> Logout
        </button>
      </div>
    </>
  );
}

function AdminLayout() {
  const { session, snapshot: { user } } = useAdminSession();
  const { pathname } = useLocation();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const currentPage = adminMenu.find(({ path }) => pathname === path || pathname.startsWith(path + '/'));
  const today = new Date().toLocaleDateString('en-GB', {
    weekday: 'long', day: '2-digit', month: 'long', year: 'numeric',
    timeZone: currentPage?.path === '/admin/bookings' ? BOOKING_TIME_ZONE : undefined,
  });

  useEffect(() => {
    if (!drawerOpen) return;
    const desktop = window.matchMedia('(min-width: 80rem)');
    const closeDrawer = () => setDrawerOpen(false);
    const closeOnDesktop = (event) => { if (event.matches) closeDrawer(); };
    desktop.addEventListener('change', closeOnDesktop);
    window.addEventListener('popstate', closeDrawer);
    return () => {
      desktop.removeEventListener('change', closeOnDesktop);
      window.removeEventListener('popstate', closeDrawer);
    };
  }, [drawerOpen]);

  const closeDrawer = () => setDrawerOpen(false);
  const initials = Array.from(user.name.trim().split(/\s+/).slice(0, 2)
    .map(part => Array.from(part)[0]).join('').toLocaleUpperCase()).slice(0, 2).join('');
  return (
    <div className="admin-shell flex min-h-screen bg-black text-white">
      <aside className="sticky top-0 hidden h-screen w-56 shrink-0 flex-col border-r border-adm-line bg-adm-side px-4 py-5 xl:flex">
        <Sidebar user={user} onLogout={session.logout} />
      </aside>
      {drawerOpen && (
        <AdminDialog id="admin-drawer" labelledBy="admin-drawer-title" onDismiss={closeDrawer} className="inset-y-0 right-auto left-0 m-0 h-dvh max-h-none w-[min(20rem,calc(100%-2rem))]">
          <div className="flex h-full flex-col border-r border-adm-line bg-adm-side p-4">
            <Sidebar user={user} onLogout={session.logout} onClose={closeDrawer} />
          </div>
        </AdminDialog>
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex min-h-[60px] min-w-0 items-center justify-between gap-2 border-b border-adm-line px-3 sm:px-5 md:px-7">
          <div className="flex min-w-0 items-center gap-2">
            <button
              type="button" aria-label="Open admin navigation" aria-haspopup="dialog"
              aria-expanded={drawerOpen} aria-controls={drawerOpen ? 'admin-drawer' : undefined}
              onClick={(event) => {
                event.currentTarget.focus({ preventScroll: true });
                setDrawerOpen(true);
              }}
              className={iconButton + ' xl:hidden'}
            >
              <Menu aria-hidden="true" size={21} />
            </button>
            <div className="min-w-0 py-1">
              <h1 className="text-sm leading-tight font-medium">{currentPage?.label ?? 'Admin'}</h1>
              <p className="mt-0.5 text-[10px] text-adm-muted">{today}</p>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-1 sm:gap-3 md:gap-4">
            <button type="button" aria-label="Notifications" className={iconButton + ' xl:size-auto'}>
              <Bell aria-hidden="true" size={17} />
            </button>
            <div className="flex items-center gap-2" title={user.name + ' · ' + user.role}>
              <span className="grid size-8 place-items-center rounded-full bg-adm-chip text-[10px] font-semibold">{initials}</span>
              <div className="hidden max-w-44 sm:block">
                <p className="truncate text-[11px] font-semibold">{user.name}</p>
                <p className="text-[10px] text-adm-muted">{user.role}</p>
              </div>
            </div>
          </div>
        </header>
        <main className="w-full min-w-0 flex-1 p-3 sm:p-4 md:p-6">
          <Outlet />
        </main>
      </div>
    </div>
  );
}

export default AdminLayout;
