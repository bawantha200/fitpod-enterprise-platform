import { useEffect, useId, useRef, useState } from 'react';
import { Link, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { Bell, ChevronDown, LogOut, PanelLeftClose, PanelLeftOpen, Menu, X } from 'lucide-react';
import {
  adminWorkspaces, commonAdminMenu, findAdminNavItem, readAdminWorkspace,
  rememberAdminWorkspace, resolveAdminWorkspace,
} from './adminMenu';
import { BOOKING_TIME_ZONE } from '../features/booking-management/models/bookingDates';
import OperationsDashboard from '../features/dashboard/views/OperationsDashboard.jsx';
import { canOpenAdminPath, canOpenBusinessDashboard, normalizeAdminPath } from '../auth/adminPermissions.js';
import { useAdminSession } from '../auth/adminSessionContext';
import AdminDialog from '../../shared/components/Dialog';
import { createInitialHeaderContent } from '../../shared/models/website-content/websiteContentContract';
import './adminLayout.css';

const iconButton = 'grid size-11 shrink-0 place-items-center rounded-lg text-adm-muted hover:bg-adm-chip hover:text-white focus-visible:outline-2 focus-visible:outline-adm-lime';
const { wordmark, logoReference } = createInitialHeaderContent().sections.brand;
const sidebarPreferenceKey = 'fitpod.admin.sidebar-collapsed';

export function Sidebar({ user, workspace, activePath, onLogout, onClose, collapsed = false, onToggle,
  commonExpanded, onToggleCommon, scrollPositionRef }) {
  const drawer = Boolean(onClose);
  const navigation = useRef(null);
  const commonId = useId();
  const commonMenu = commonAdminMenu.filter(item => canOpenAdminPath(user, item.path));
  const workspaceMenu = adminWorkspaces[workspace].menu.filter(item => canOpenAdminPath(user, item.path));
  const commonActive = commonMenu.some(item => item.path === activePath);
  const toggleLabel = collapsed ? 'Expand admin sidebar' : 'Collapse admin sidebar';
  const ToggleIcon = collapsed ? PanelLeftOpen : PanelLeftClose;
  const staffManagementBrand = activePath === '/admin/staff' || activePath === '/admin/roles';

  useEffect(() => {
    if (scrollPositionRef) navigation.current.scrollTop = scrollPositionRef.current;
  }, [scrollPositionRef]);

  const menuLinks = (items, state) => items.map(({ label, path, icon: Icon }) => {
    const isActive = activePath === path;
    return (
      <Link
        key={path} to={path} state={state} onClick={onClose} aria-current={isActive ? 'page' : undefined}
        title={collapsed ? label : undefined}
        className={
          'relative flex items-center gap-3 rounded-md px-2 py-2.5 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-adm-lime ' +
          (collapsed ? 'min-h-[var(--admin-workspace-row)] justify-center ' : drawer ? 'min-h-11 text-sm ' : 'text-[11px] ') +
          (isActive
            ? 'bg-[#191919] font-semibold text-adm-lime ' + (drawer ? 'border-l-[3px] border-adm-lime' : '')
            : 'text-adm-muted hover:bg-adm-chip hover:text-white')
        }
      >
        <Icon aria-hidden="true" size={14} className="shrink-0" />
        <span className={collapsed ? 'sr-only' : undefined}>{label}</span>
      </Link>
    );
  });

  return (
    <>
      <header className="shrink-0">
        <div className={`mb-4 flex items-center [@media(max-height:580px)]:mb-2 ${collapsed ? 'flex-col gap-1' : 'justify-between px-1'}`}>
          <div id={drawer ? 'admin-drawer-title' : undefined} className="flex shrink-0 items-center gap-2.5">
            <img src={logoReference} alt={collapsed ? (staffManagementBrand ? '.FitPod' : 'FitPod') : ''} width="40" height="40"
              className="size-10 rounded-full border border-adm-lime/70 object-cover shadow-[0_0_18px_rgba(182,255,0,0.12)]" />
            {!collapsed && (
              <span className="text-[25px] font-extrabold tracking-[-1.4px] text-white">
                {staffManagementBrand ? <><span className="text-adm-lime">.</span>FitPod</> : <>{wordmark}<span className="ml-0.5 text-adm-lime">.</span></>}
              </span>
            )}
          </div>
          {drawer ? (
            <button data-dialog-focus type="button" aria-label="Close admin navigation" onClick={onClose} className={iconButton}>
              <X aria-hidden="true" size={20} />
            </button>
          ) : (
            <button type="button" onClick={onToggle} aria-label={toggleLabel} title={toggleLabel}
              aria-controls="admin-desktop-sidebar" aria-expanded={!collapsed} className={iconButton}>
              <ToggleIcon aria-hidden="true" size={17} />
            </button>
          )}
        </div>
        {drawer && <p className="mb-3 wrap-anywhere px-1 text-xs text-adm-muted">{user.name} · {user.role}</p>}
        <nav aria-label="Business workspace" className={`mb-4 grid gap-1 rounded-xl border border-adm-line bg-adm-card p-1 [@media(max-height:580px)]:mb-2 ${collapsed ? 'grid-cols-1' : 'grid-cols-2'}`}>
          {Object.entries(adminWorkspaces).filter(([, item]) => canOpenAdminPath(user, item.dashboard)).map(([id, { label, icon: Icon, dashboard }]) => (
          <Link key={id} to={dashboard} onClick={onClose} aria-current={id === workspace ? 'true' : undefined} title={collapsed ? label : undefined}
              className={'flex min-h-10 min-w-0 items-center justify-center gap-2 rounded-lg border px-2 text-xs font-semibold focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-adm-lime ' +
                (id === workspace ? 'border-adm-lime/40 bg-adm-lime/10 text-adm-lime' : 'border-transparent text-adm-muted hover:bg-adm-chip hover:text-white')}>
              <Icon aria-hidden="true" size={15} className="shrink-0" />
              <span className={collapsed ? 'sr-only' : undefined}>{label}</span>
            </Link>
          ))}
        </nav>
      </header>
      <nav ref={navigation} aria-label="Admin navigation" className="admin-sidebar-menu admin-sidebar-nav min-h-0 flex-1"
        onScroll={scrollPositionRef ? event => { scrollPositionRef.current = event.currentTarget.scrollTop; } : undefined}>
        <section className={`flex flex-col ${collapsed ? '' : 'gap-1'}`}>
          <h2 className={collapsed ? 'sr-only' : 'shrink-0 px-2 text-[10px] leading-4 font-semibold uppercase tracking-wide text-adm-muted'}>
            {adminWorkspaces[workspace].label} Management
          </h2>
          <div className="admin-workspace-nav space-y-1">
            {menuLinks(workspaceMenu)}
          </div>
        </section>
        {commonMenu.length > 0 && <section className="mt-4 flex flex-col gap-1 border-t border-adm-line pt-3 [@media(max-height:580px)]:mt-2 [@media(max-height:580px)]:pt-2">
          <h2>
            <button type="button" aria-expanded={commonExpanded} aria-controls={commonId}
              title={collapsed ? 'Common Administration' : undefined} onClick={onToggleCommon}
              className={`flex w-full items-center rounded-md px-2 text-[10px] font-semibold uppercase tracking-wide hover:bg-adm-chip hover:text-white focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-adm-lime
                ${collapsed ? 'min-h-11 justify-center' : 'min-h-9 justify-between gap-2 text-left'} ${commonActive ? 'text-adm-lime' : 'text-adm-muted'}`}>
              <span className={collapsed ? 'sr-only' : undefined}>Common Administration</span>
              <ChevronDown aria-hidden="true" size={15} className={commonExpanded ? 'shrink-0 rotate-180' : 'shrink-0'} />
            </button>
          </h2>
          <div id={commonId} role="group" aria-label="Common Administration" hidden={!commonExpanded} className="space-y-1">
            {menuLinks(commonMenu, { adminWorkspace: workspace })}
          </div>
        </section>}
      </nav>
      <footer className="mt-4 shrink-0 border-t border-adm-line pt-4 [@media(max-height:580px)]:mt-2 [@media(max-height:580px)]:pt-2">
        {!collapsed && <p className="mb-3 px-1 text-[10px] text-adm-muted [@media(max-height:580px)]:mb-1">One pod. Your space.</p>}
        <button type="button" onClick={onLogout} title={collapsed ? 'Logout' : undefined}
          className={`flex min-h-11 w-full items-center gap-2 rounded-md border border-adm-red/20 bg-adm-red/8 px-2 py-2 text-xs text-adm-red/85 hover:border-adm-red/40 hover:bg-adm-red/15 hover:text-adm-red focus-visible:outline-2 focus-visible:outline-adm-red ${collapsed ? 'justify-center' : ''}`}>
          <LogOut aria-hidden="true" size={15} />
          <span className={collapsed ? 'sr-only' : undefined}>Logout</span>
        </button>
      </footer>
    </>
  );
}

function AdminLayout() {
  const { session, snapshot: { user } } = useAdminSession();
  const { pathname, search, hash, state } = useLocation();
  const navigate = useNavigate();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(() => {
    try {
      return window.sessionStorage.getItem(sidebarPreferenceKey) === 'true';
    } catch {
      return false;
    }
  });
  const [commonExpanded, setCommonExpanded] = useState(false);
  const toggleCommon = () => setCommonExpanded(open => !open);
  const drawerScrollPositionRef = useRef(0);
  const canonicalPath = normalizeAdminPath(pathname);
  const currentPage = findAdminNavItem(canonicalPath, hash);
  const workspace = resolveAdminWorkspace(canonicalPath, state?.adminWorkspace, readAdminWorkspace());
  const canOpen = canOpenAdminPath(user, pathname);
  const dashboard = adminWorkspaces[workspace].dashboard;
  const showOperations = canonicalPath === dashboard
    && !canOpenBusinessDashboard(user, workspace);
  const today = new Date().toLocaleDateString('en-GB', {
    weekday: 'long', day: '2-digit', month: 'long', year: 'numeric',
    timeZone: currentPage?.path.split('#')[0] === '/admin/bookings' ? BOOKING_TIME_ZONE : undefined,
  });

  useEffect(() => {
    rememberAdminWorkspace(workspace);
    if (currentPage && !currentPage.workspace && state?.adminWorkspace !== workspace) {
      navigate({ pathname, search, hash }, { replace: true, state: { ...state, adminWorkspace: workspace } });
    }
  }, [currentPage, hash, navigate, pathname, search, state, workspace]);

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
  const toggleSidebar = () => {
    const next = !collapsed;
    setCollapsed(next);
    try {
      if (next) window.sessionStorage.setItem(sidebarPreferenceKey, 'true');
      else window.sessionStorage.removeItem(sidebarPreferenceKey);
    } catch {
      // The current layout still works when browser storage is blocked.
    }
  };
  const initials = Array.from(user.name.trim().split(/\s+/).slice(0, 2)
    .map(part => Array.from(part)[0]).join('').toLocaleUpperCase()).slice(0, 2).join('');
  return (
    <div className="admin-shell flex min-h-screen bg-black text-white">
      <aside id="admin-desktop-sidebar" className={`sticky top-0 hidden h-dvh shrink-0 flex-col overflow-hidden border-r border-adm-line bg-adm-side py-5 [@media(max-height:580px)]:py-2 xl:flex ${collapsed ? 'admin-sidebar-rail w-18 px-2' : 'w-56 px-4'}`}>
        <Sidebar user={user} workspace={workspace} activePath={currentPage?.path} onLogout={session.logout} collapsed={collapsed} onToggle={toggleSidebar}
          commonExpanded={commonExpanded} onToggleCommon={toggleCommon} />
      </aside>
      {drawerOpen && (
        <AdminDialog id="admin-drawer" labelledBy="admin-drawer-title" onDismiss={closeDrawer} className="inset-y-0 right-auto left-0 m-0 h-dvh max-h-none w-[min(20rem,calc(100%-2rem))] overflow-hidden">
          <div className="flex h-full min-h-0 flex-col overflow-hidden border-r border-adm-line bg-adm-side p-4 [@media(max-height:580px)]:py-2">
            <Sidebar user={user} workspace={workspace} activePath={currentPage?.path} onLogout={session.logout} onClose={closeDrawer}
              commonExpanded={commonExpanded} onToggleCommon={toggleCommon} scrollPositionRef={drawerScrollPositionRef} />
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
              <h1 className="text-sm leading-tight font-medium">{canOpen ? currentPage?.label ?? 'Admin' : 'Admin'}</h1>
              <p className="mt-0.5 text-[10px] text-adm-muted">{today}</p>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-1 sm:gap-3 md:gap-4">
            {canOpenAdminPath(user, '/admin/notifications') && <button type="button" aria-label="Notifications" className={iconButton + ' xl:size-auto'}>
              <Bell aria-hidden="true" size={17} />
            </button>}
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
          {!canOpen ? <section className="rounded-xl border border-adm-line bg-adm-card p-5">
            <h2 className="text-lg font-semibold">Access denied</h2>
            <p className="mt-2 text-sm text-adm-muted">Your account cannot open this page.</p>
            {canOpenAdminPath(user, dashboard) && <Link className="mt-4 inline-flex min-h-11 items-center text-adm-lime underline focus-visible:outline-2" to={dashboard}>
              Return to workspace dashboard
            </Link>}
          </section> : showOperations ? <OperationsDashboard workspace={workspace} /> : <Outlet />}
        </main>
      </div>
    </div>
  );
}

export default AdminLayout;
