import { useEffect, useId, useRef, useState } from 'react';
import { Link, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { Bell, ChevronDown, PanelLeftClose, PanelLeftOpen, Menu, X } from 'lucide-react';
import {
  adminWorkspaces, commonAdminMenu, findAdminNavItem, readAdminWorkspace,
  rememberAdminWorkspace, resolveAdminWorkspace,
} from './adminMenu';
import OperationsDashboard from '../features/dashboard/views/OperationsDashboard.jsx';
import { canOpenAdminPath, canOpenBusinessDashboard, hasAdminPermission, normalizeAdminPath } from '../auth/adminPermissions.js';
import { useAdminSession } from '../auth/adminSessionContext';
import AdminPasswordChangeDialog from '../auth/AdminPasswordChangeDialog';
import AdminDialog from '../../shared/components/Dialog';
import PortalSidebarFooter from '../../shared/components/PortalSidebarFooter';
import PortalHeaderTitle from '../../shared/components/PortalHeaderTitle';
import PortalBrand from '../../shared/components/PortalBrand';
import usePublishedPortalLogo from '../../shared/components/usePublishedPortalLogo';
import './adminLayout.css';
import PortalProfileMenu from '../../shared/components/PortalProfileMenu';

const iconButton = 'grid size-11 shrink-0 place-items-center rounded-lg text-adm-muted hover:bg-adm-chip hover:text-white focus-visible:outline-2 focus-visible:outline-adm-lime';
const sidebarPreferenceKey = 'fitpod.admin.sidebar-collapsed';

export function Sidebar({ user, logo, workspace, activePath, onLogout, onClose, collapsed = false, onToggle,
  commonExpanded, onToggleCommon, scrollPositionRef }) {
  const drawer = Boolean(onClose);
  const navigation = useRef(null);
  const commonId = useId();
  const commonMenu = commonAdminMenu.filter(item => canOpenAdminPath(user, item.path));
  const workspaceMenu = adminWorkspaces[workspace].menu.filter(item => canOpenAdminPath(user, item.path));
  const commonActive = commonMenu.some(item => item.path === activePath);
  const toggleLabel = collapsed ? 'Expand admin sidebar' : 'Collapse admin sidebar';
  const ToggleIcon = collapsed ? PanelLeftOpen : PanelLeftClose;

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
          'relative flex items-center min-h-(--portal-nav-height) gap-3 rounded-md px-2 py-2 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-adm-lime ' +
          (collapsed ? 'justify-center ' : 'text-(length:--portal-nav-font) ') +
          (isActive
            ? 'bg-[#191919] font-semibold text-adm-lime ' + (drawer ? 'border-l-[3px] border-adm-lime' : '')
            : 'text-adm-muted hover:bg-adm-chip hover:text-white')
        }
      >
        <Icon aria-hidden="true" className="size-(--portal-nav-icon) shrink-0" />
        <span className={collapsed ? 'sr-only' : undefined}>{label}</span>
      </Link>
    );
  });

  return (
    <>
      <header className="shrink-0">
        <div className={`mb-4 flex items-center [@media(max-height:580px)]:mb-2 ${collapsed ? 'flex-col gap-1' : 'justify-between px-1'}`}>
          <PortalBrand id={drawer ? 'admin-drawer-title' : undefined} logo={logo} compact={collapsed} />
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
      <PortalSidebarFooter name={user.name} compact={collapsed} onLogout={onLogout} />
    </>
  );
}

function AdminLayout() {
  const { session, snapshot: { user } } = useAdminSession();
  const logo = usePublishedPortalLogo();
  const { pathname, search, hash, state } = useLocation();
  const navigate = useNavigate();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [passwordOpen, setPasswordOpen] = useState(false);
  const canChangePassword = user.role === 'SUPER_ADMIN' && ['portal.access', 'portal.full_access', 'admin_membership.manage', 'security.manage']
    .every(permission => hasAdminPermission(user, permission));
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
  return (
    <div className="admin-shell portal-density flex min-h-screen bg-black text-white">
      <aside id="admin-desktop-sidebar" className={`sticky top-0 hidden h-dvh shrink-0 flex-col overflow-hidden border-r border-adm-line bg-adm-side py-5 [@media(max-height:580px)]:py-2 xl:flex ${collapsed ? 'admin-sidebar-rail w-(--portal-sidebar-collapsed-width) px-2' : 'w-(--portal-sidebar-width) px-4'}`}>
        <Sidebar user={user} logo={logo} workspace={workspace} activePath={currentPage?.path} onLogout={session.logout} collapsed={collapsed} onToggle={toggleSidebar}
          commonExpanded={commonExpanded} onToggleCommon={toggleCommon} />
      </aside>
      {drawerOpen && (
        <AdminDialog id="admin-drawer" labelledBy="admin-drawer-title" onDismiss={closeDrawer} className="inset-y-0 right-auto left-0 m-0 h-dvh max-h-none w-[min(20rem,calc(100%-2rem))] overflow-hidden">
          <div className="flex h-full min-h-0 flex-col overflow-hidden border-r border-adm-line bg-adm-side p-4 [@media(max-height:580px)]:py-2">
            <Sidebar user={user} logo={logo} workspace={workspace} activePath={currentPage?.path} onLogout={session.logout} onClose={closeDrawer}
              commonExpanded={commonExpanded} onToggleCommon={toggleCommon} scrollPositionRef={drawerScrollPositionRef} />
          </div>
        </AdminDialog>
      )}

      {canChangePassword && passwordOpen && <AdminPasswordChangeDialog onClose={() => setPasswordOpen(false)} />}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex min-h-(--portal-header-height) min-w-0 items-center justify-between gap-2 border-b border-adm-line px-(--portal-content-padding)">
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
            <PortalHeaderTitle title={canOpen ? currentPage?.label ?? 'Admin' : 'Admin'} />
          </div>
          <div className="flex shrink-0 items-center gap-1 sm:gap-3 md:gap-4">
            {canOpenAdminPath(user, '/admin/notifications') && <button type="button" aria-label="Notifications" className={iconButton + ' xl:size-auto'}>
              <Bell aria-hidden="true" size={17} />
            </button>}
            <PortalProfileMenu user={user} profilePath="/admin/profile" portal="Admin" />
          </div>
        </header>
        <main className="w-full min-w-0 flex-1 p-(--portal-content-padding)">
          {!canOpen ? <section className="rounded-xl border border-adm-line bg-adm-card p-5">
            <h2 className="text-lg font-semibold">Access denied</h2>
            <p className="mt-2 text-sm text-adm-muted">Your account cannot open this page.</p>
            {canOpenAdminPath(user, dashboard) && <Link className="mt-4 inline-flex min-h-11 items-center text-adm-lime underline focus-visible:outline-2" to={dashboard}>
              Return to workspace dashboard
            </Link>}
          </section> : showOperations ? <OperationsDashboard workspace={workspace} /> : <Outlet context={canChangePassword ? () => setPasswordOpen(true) : null} />}
        </main>
      </div>
    </div>
  );
}

export default AdminLayout;
