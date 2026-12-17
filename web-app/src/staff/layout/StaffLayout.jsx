import { useEffect, useState } from 'react';
import { NavLink, Outlet } from 'react-router-dom';
import { LayoutDashboard, LogOut, Menu, PanelLeftClose, PanelLeftOpen, UserRound, X } from 'lucide-react';
import Dialog from '../../shared/components/Dialog';
import StaffBrand from '../components/StaffBrand';
import { useStaffSession } from '../auth/staffSessionContext';
import { getStaffNavigation } from '../staffMenu';
import '../../shared/components/portalScrollbar.css';

const preferenceKey = 'fitpod.staff.sidebar-collapsed';
const iconButton = 'grid size-11 shrink-0 place-items-center rounded-lg text-adm-muted hover:bg-adm-chip hover:text-white focus-visible:outline-2 focus-visible:outline-adm-lime';

function StaffLink({ to, label, icon: Icon, compact, onNavigate }) {
  return (
    <NavLink to={to} end onClick={onNavigate} title={compact ? label : undefined}
      className={({ isActive }) => 'flex min-h-11 items-center gap-3 rounded-lg px-2 text-sm focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-adm-lime ' +
        (compact ? 'justify-center ' : '') +
        (isActive ? 'bg-adm-lime/10 font-semibold text-adm-lime ring-1 ring-inset ring-adm-lime/25' : 'text-adm-muted hover:bg-adm-chip hover:text-white')}>
      <Icon size={17} aria-hidden="true" className="shrink-0" />
      <span className={compact ? 'sr-only' : undefined}>{label}</span>
    </NavLink>
  );
}

function StaffSidebar({ session, groups, compact = false, onToggle, onClose, onLogout }) {
  const ToggleIcon = compact ? PanelLeftOpen : PanelLeftClose;
  const toggleLabel = compact ? 'Expand Staff sidebar' : 'Collapse Staff sidebar';
  return (
    <>
      <header className={`mb-4 flex shrink-0 items-center gap-2 ${compact ? 'flex-col' : 'justify-between'}`}>
        <StaffBrand compact={compact} />
        {onClose ? (
          <button type="button" aria-label="Close Staff navigation" onClick={onClose} data-dialog-focus className={iconButton}><X size={20} aria-hidden="true" /></button>
        ) : (
          <button type="button" aria-label={toggleLabel} title={toggleLabel} aria-expanded={!compact}
            aria-controls="staff-desktop-sidebar" onClick={onToggle} className={iconButton}><ToggleIcon size={18} aria-hidden="true" /></button>
        )}
      </header>
      <nav aria-label="Staff navigation" className="portal-scrollbar min-h-0 flex-1 space-y-4 overflow-y-auto pr-1">
        <StaffLink to="/staff/dashboard" label="Dashboard" icon={LayoutDashboard} compact={compact} onNavigate={onClose} />
        {groups.map(group => (
          <div key={group.id} className="space-y-1">
            <p className={compact ? 'sr-only' : 'px-2 text-[10px] font-semibold uppercase tracking-wider text-adm-muted'}>{group.label}</p>
            {group.features.map(({ id, path, label, icon }) => (
              <StaffLink key={id} to={path} label={label} icon={icon} compact={compact} onNavigate={onClose} />
            ))}
          </div>
        ))}
        <StaffLink to="/staff/profile" label="My Profile" icon={UserRound} compact={compact} onNavigate={onClose} />
      </nav>
      <footer className="mt-3 shrink-0 space-y-2 border-t border-adm-line pt-3">
        <div className={compact ? 'sr-only' : 'px-2 text-sm'}>
          <p className="font-semibold">{session.name}</p>
        </div>
        <button type="button" onClick={onLogout} title={compact ? 'Logout' : undefined}
          className={`flex min-h-11 w-full items-center gap-2 rounded-lg border border-adm-red/20 bg-adm-red/8 px-2 text-sm text-adm-red/85 hover:border-adm-red/40 hover:bg-adm-red/15 hover:text-adm-red focus-visible:outline-2 focus-visible:outline-adm-red ${compact ? 'justify-center' : ''}`}>
          <LogOut aria-hidden="true" size={17} /><span className={compact ? 'sr-only' : undefined}>Logout</span>
        </button>
      </footer>
    </>
  );
}

export default function StaffLayout() {
  const { session, warning, continueSession, logout } = useStaffSession();
  const groups = getStaffNavigation(session.permissions);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [compact, setCompact] = useState(() => {
    try { return window.sessionStorage.getItem(preferenceKey) === 'true'; } catch { return false; }
  });
  useEffect(() => {
    if (!drawerOpen) return;
    const desktop = window.matchMedia('(min-width: 80rem)');
    const close = () => setDrawerOpen(false);
    const closeOnDesktop = event => { if (event.matches) close(); };
    desktop.addEventListener('change', closeOnDesktop);
    window.addEventListener('popstate', close);
    return () => {
      desktop.removeEventListener('change', closeOnDesktop);
      window.removeEventListener('popstate', close);
    };
  }, [drawerOpen]);

  function toggleSidebar() {
    const next = !compact;
    setCompact(next);
    try { window.sessionStorage.setItem(preferenceKey, String(next)); } catch { /* Keep the current layout. */ }
  }

  const closeDrawer = () => setDrawerOpen(false);
  return (
    <div className="flex min-h-dvh bg-black text-white">
      <aside id="staff-desktop-sidebar"
        className={`sticky top-0 hidden h-dvh shrink-0 flex-col overflow-hidden border-r border-adm-line bg-adm-side py-4 xl:flex ${compact ? 'w-18 px-2' : 'w-60 px-4'}`}>
        <StaffSidebar session={session} groups={groups} compact={compact} onToggle={toggleSidebar} onLogout={logout} />
      </aside>
      {drawerOpen && (
        <Dialog id="staff-navigation-drawer" labelledBy="staff-navigation-title" onDismiss={closeDrawer}
          className="inset-y-0 left-0 right-auto m-0 h-dvh max-h-none w-[min(20rem,calc(100%-2rem))] overflow-hidden">
          <div className="flex h-full flex-col border-r border-adm-line bg-adm-side p-4">
            <h2 id="staff-navigation-title" className="sr-only">Staff navigation</h2>
            <StaffSidebar session={session} groups={groups} onClose={closeDrawer} onLogout={logout} />
          </div>
        </Dialog>
      )}
      <div className="min-w-0 flex-1">
        <header className="flex min-h-[60px] items-center gap-3 border-b border-adm-line px-3 sm:px-6">
          <button type="button" aria-label="Open Staff navigation" aria-haspopup="dialog" aria-expanded={drawerOpen}
            aria-controls={drawerOpen ? 'staff-navigation-drawer' : undefined} onClick={event => {
              event.currentTarget.focus({ preventScroll: true });
              setDrawerOpen(true);
            }} className={iconButton + ' xl:hidden'}>
            <Menu size={21} aria-hidden="true" />
          </button>
          <div className="xl:hidden"><StaffBrand /></div>
          <span className="hidden text-sm font-semibold xl:inline">Staff Portal</span>
        </header>
        {warning && (
          <div role="status" className="flex flex-wrap items-center gap-3 border-b border-adm-line bg-adm-card p-3 text-sm">
            <span>Your Staff session is about to expire.</span>
            <button type="button" onClick={continueSession} className="text-adm-lime underline">Continue Session</button>
          </div>
        )}
        <main className="min-w-0 p-3 sm:p-5 md:p-6"><Outlet /></main>
      </div>
    </div>
  );
}
