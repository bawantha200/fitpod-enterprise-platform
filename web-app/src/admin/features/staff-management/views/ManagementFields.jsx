import { X } from 'lucide-react';
import Dialog from '../../../../shared/components/Dialog';

export const field = 'w-full min-w-0 rounded-lg border border-adm-line bg-adm-side px-3 py-2 text-sm focus-visible:outline-2 focus-visible:outline-adm-lime';
export const action = 'rounded-lg border border-adm-line px-3 py-2 text-sm font-semibold hover:bg-adm-chip focus-visible:outline-2 focus-visible:outline-adm-lime disabled:opacity-50';
export const primary = action + ' bg-adm-lime text-black hover:bg-adm-lime/85';

export function ResourceState({ data, error, retry, children }) {
  if (error) return <div role="alert" className="space-y-2"><p>{error}</p><button className={action} onClick={retry}>Retry</button></div>;
  if (!data) return <p role="status" className="text-adm-muted">Loading…</p>;
  return children;
}

export function ManagementDialog({ title, onClose, children, busy }) {
  return (
    <Dialog id="staff-management-dialog" labelledBy="staff-management-dialog-title" onDismiss={onClose} dismissible={!busy}
      className="inset-0 m-auto max-h-[calc(100dvh_-_1.5rem)] w-[min(38rem,calc(100%_-_1.5rem))] overflow-y-auto overscroll-contain rounded-2xl shadow-2xl backdrop:backdrop-blur-sm">
      <div className="space-y-4 rounded-2xl border border-adm-line bg-adm-card p-4 sm:p-6">
        <header className="flex items-center justify-between gap-3 border-b border-adm-line pb-4">
          <h2 id="staff-management-dialog-title" className="text-lg font-semibold">{title}</h2>
          <button type="button" aria-label="Close" className={action + ' grid size-10 shrink-0 place-items-center p-0 text-adm-muted hover:text-white'} onClick={onClose} disabled={busy}>
            <X size={19} aria-hidden="true" />
          </button>
        </header>
        {children}
      </div>
    </Dialog>
  );
}

export function ReasonField() {
  return <label className="block space-y-1 text-sm"><span>Reason</span><select name="reason" className={field}>
    <option>Access review</option><option>Employment change</option><option>Operator request</option>
  </select></label>;
}

export function EffectivePermissions({ permissions }) {
  return <section className="space-y-2">
    <h3 className="font-semibold">Effective operational permissions</h3>
    {permissions.length ? <ul className="flex flex-wrap gap-2">{permissions.map(code => (
      <li key={code} className="max-w-full break-words rounded bg-adm-chip px-2 py-1 text-xs">{code}</li>
    ))}</ul> : <p className="text-sm text-adm-muted">No operational access.</p>}
  </section>;
}
