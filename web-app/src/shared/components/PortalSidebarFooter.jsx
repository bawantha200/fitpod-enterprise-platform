import { useEffect, useRef, useState } from 'react';
import { LogOut } from 'lucide-react';

function SidebarName({ name }) {
  const nameRef = useRef(null);
  const [truncated, setTruncated] = useState(false);
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    const element = nameRef.current;
    const measure = () => setTruncated(element.scrollWidth > element.clientWidth);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [name]);

  return (
    <div className="group relative mb-2 min-w-0" onMouseLeave={() => setDismissed(false)}>
      <p ref={nameRef} tabIndex={truncated ? 0 : undefined}
        onBlur={() => setDismissed(false)}
        onKeyDown={event => { if (event.key === 'Escape') setDismissed(true); }}
        className="portal-sidebar-name truncate rounded-sm px-2 text-[11px] font-normal text-adm-muted focus-visible:outline-2 focus-visible:outline-adm-lime">
        {name}
      </p>
      {truncated && !dismissed && <span aria-hidden="true"
        className="absolute inset-x-0 bottom-full z-10 hidden rounded-md border border-adm-line bg-adm-card px-2 py-1 text-xs wrap-anywhere whitespace-normal text-white shadow-md group-hover:block group-focus-within:block">
        {name}
      </span>}
    </div>
  );
}

export default function PortalSidebarFooter({ name, compact, onLogout }) {
  return (
    <footer className="mt-3 shrink-0 border-t border-adm-line pt-3 [@media(max-height:580px)]:mt-2 [@media(max-height:580px)]:pt-2">
      {!compact && <SidebarName name={name} />}
      <button type="button" onClick={onLogout} title={compact ? 'Log Out' : undefined}
        className={`flex min-h-11 w-full items-center gap-2 rounded-lg border border-adm-red/20 bg-adm-red/8 px-2 text-xs text-adm-red/85 hover:border-adm-red/40 hover:bg-adm-red/15 hover:text-adm-red focus-visible:outline-2 focus-visible:outline-adm-red ${compact ? 'justify-center' : ''}`}>
        <LogOut aria-hidden="true" size={16} />
        <span className={compact ? 'sr-only' : undefined}>Log Out</span>
      </button>
    </footer>
  );
}
