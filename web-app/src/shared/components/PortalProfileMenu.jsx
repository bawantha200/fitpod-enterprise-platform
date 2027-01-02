import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { ChevronDown, UserRound } from 'lucide-react';
import { Link } from 'react-router-dom';
import './portalAccount.css';
import { AccountBadges } from './PortalAccountIdentity';
import { accountInitials, accountRoles } from './accountIdentityFormat';

export default function PortalProfileMenu({ user, profilePath, portal = 'Portal' }) {
  const [open, setOpen] = useState(false);
  const root = useRef(null);
  const trigger = useRef(null);
  const focusFirst = useRef(false);
  const panelId = useId();
  useLayoutEffect(() => {
    if (open && focusFirst.current) root.current?.querySelector('a')?.focus();
    focusFirst.current = false;
  }, [open]);
  useEffect(() => {
    if (!open) return undefined;
    const close = event => { if (!root.current?.contains(event.target)) setOpen(false); };
    const escape = event => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      setOpen(false);
      trigger.current?.focus();
    };
    document.addEventListener('pointerdown', close); document.addEventListener('keydown', escape);
    return () => { document.removeEventListener('pointerdown', close); document.removeEventListener('keydown', escape); };
  }, [open]);
  const roles = accountRoles(user).map(role => role.label).join(', ');
  return <div ref={root} className="relative" onBlur={event => {
    if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) setOpen(false);
  }}>
    <button ref={trigger} type="button" aria-controls={open ? panelId : undefined} aria-expanded={open} aria-label={`${user.name} profile menu`}
      onClick={event => {
        focusFirst.current = event.detail === 0;
        setOpen(!open);
      }}
      onKeyDown={event => {
        if (!['Enter', ' ', 'ArrowDown'].includes(event.key)) return;
        event.preventDefault();
        if (open) root.current?.querySelector('a')?.focus();
        else {
          focusFirst.current = true;
          setOpen(true);
        }
      }} className="flex min-h-11 items-center gap-2 rounded-lg px-2 text-left hover:bg-adm-chip focus-visible:outline-2 focus-visible:outline-adm-lime">
      <span className="grid size-8 shrink-0 place-items-center rounded-full bg-adm-chip text-[10px] font-semibold">{accountInitials(user.name)}</span>
      <span className="hidden max-w-44 sm:block"><span className="block truncate text-[11px] font-semibold">{user.name}</span><span className="block truncate text-[10px] text-adm-muted">{roles}</span></span>
      <ChevronDown size={15} className="text-adm-muted" aria-hidden="true" />
    </button>
    {open && <div id={panelId} role="group" aria-label={`${portal} account menu`} className="portal-account absolute right-0 z-30 mt-2 w-[min(var(--portal-dropdown-width),calc(100vw-1.5rem))] overflow-hidden rounded-xl border border-adm-line bg-adm-card p-2 shadow-2xl">
      <div className="border-b border-adm-line px-3 py-3">
        <p className="wrap-anywhere text-sm font-semibold">{user.name}</p>
        <p className="wrap-anywhere text-xs text-adm-muted">{user.email}</p>
        <AccountBadges user={user} />
      </div>
      <Link to={profilePath} onClick={() => { trigger.current?.focus(); setOpen(false); }} className="mt-2 flex min-h-(--portal-action-height) items-center gap-3 rounded-lg px-3 text-sm hover:bg-adm-chip focus-visible:outline-2 focus-visible:outline-adm-lime"><UserRound aria-hidden="true" size={16} />My Profile</Link>
    </div>}
  </div>;
}
