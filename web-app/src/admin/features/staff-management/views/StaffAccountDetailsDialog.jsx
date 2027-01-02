import { useState } from 'react';
import { Check, LockKeyhole, ShieldCheck, UserRound, X } from 'lucide-react';
import Dialog from '../../../../shared/components/Dialog';
import { ResourceState } from './ManagementFields';

const focus = 'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-adm-lime';
const statusLabels = { ACTIVE: 'Active', SUSPENDED: 'Suspended', DEACTIVATED: 'Deactivated' };
const statusStyles = {
  ACTIVE: 'border-adm-green/25 bg-adm-green-bg text-adm-green',
  SUSPENDED: 'border-adm-orange/25 bg-adm-amber-bg text-adm-orange',
  DEACTIVATED: 'border-adm-red/25 bg-adm-red-bg text-adm-red',
};
const resourceNames = {
  'cafe.categories': 'Café categories',
  'cafe.menu': 'Café menu',
  'cafe.orders': 'Café orders',
  'operations.cafe_reports': 'Café reports',
  'operations.inventory_reports': 'Inventory reports',
  'inventory.stock': 'Stock',
  'inventory.movements': 'Stock movements',
  'inventory.alerts': 'Low-stock alerts',
  'inventory.materials': 'Raw materials',
  'inventory.recipes': 'Recipes',
  'inventory.purchases': 'Purchases',
  'inventory.waste': 'Waste',
};
const actionNames = {
  read: 'View',
  create: 'Create',
  update: 'Edit',
  set_availability: 'Set availability',
  create_walk_in: 'Create walk-in',
  accept: 'Accept',
  reject: 'Reject',
  prepare: 'Prepare',
  mark_ready: 'Mark ready',
  complete: 'Complete',
  adjust: 'Adjust stock',
  record: 'Record',
  export: 'Export',
};

function humanize(value) {
  return String(value).replace(/[_\.]+/g, ' ').replace(/^./, initial => initial.toUpperCase());
}

function initials(name) {
  const parts = name?.trim().split(/\s+/).filter(Boolean) ?? [];
  return (parts.length > 1 ? [parts[0], parts.at(-1)] : parts)
    .map(part => [...part][0]).join('').toLocaleUpperCase();
}

function groupPermissions(permissions) {
  const groups = new Map();
  for (const code of [...new Set(permissions)].sort()) {
    const pieces = code.split('.');
    const key = pieces.length > 1 ? pieces.slice(0, -1).join('.') : 'other';
    const label = resourceNames[key] ?? humanize(key);
    const entries = groups.get(key) ?? { key, label, entries: [] };
    entries.entries.push({ code, label: actionNames[pieces.at(-1)] ?? humanize(pieces.at(-1)) });
    groups.set(key, entries);
  }
  return [...groups.values()];
}

function DetailField({ label, children }) {
  return (
    <div className="min-w-0">
      <dt className="mb-1 text-xs font-medium text-adm-muted">{label}</dt>
      <dd className="break-words text-sm font-medium">{children || <span className="text-adm-muted">Not provided</span>}</dd>
    </div>
  );
}

function Permissions({ permissions }) {
  const [showCodes, setShowCodes] = useState(false);
  const groups = groupPermissions(permissions);
  return (
    <section aria-labelledby="staff-account-permissions" className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <ShieldCheck size={18} className="shrink-0 text-adm-lime" aria-hidden="true" />
          <h3 id="staff-account-permissions" className="text-sm font-semibold sm:text-base">Effective permissions</h3>
          <span className="rounded-full border border-adm-line bg-adm-side px-2 py-0.5 text-xs tabular-nums text-adm-muted">
            {new Set(permissions).size}
          </span>
        </div>
        {!!groups.length && <button type="button" aria-pressed={showCodes} onClick={() => setShowCodes(value => !value)}
          className={'rounded-md px-2 py-1.5 text-xs font-medium text-adm-muted hover:bg-adm-chip hover:text-white ' + focus}>
          {showCodes ? 'Hide codes' : 'Show codes'}
        </button>}
      </div>
      {groups.length ? (
        <div className="divide-y divide-adm-line overflow-hidden rounded-xl border border-adm-line bg-adm-side">
          {groups.map(group => (
            <div key={group.key} className="grid min-w-0 gap-2 px-3 py-3 sm:grid-cols-[9rem_minmax(0,1fr)] sm:items-start sm:px-4">
              <h4 className="break-words pt-1.5 text-xs font-semibold text-adm-muted">{group.label}</h4>
              <ul className="flex min-w-0 flex-wrap gap-1.5">
                {group.entries.map(entry => (
                  <li key={entry.code} title={entry.code}
                    className="inline-flex max-w-full items-start gap-1.5 rounded-md border border-adm-line/80 bg-adm-card px-2 py-1.5 text-xs">
                    <Check size={13} className="mt-px shrink-0 text-adm-green" aria-hidden="true" />
                    <span className="min-w-0">
                      <span className="break-words">{entry.label}</span>
                      {showCodes && <code className="mt-1 block break-all text-[11px] text-adm-muted">{entry.code}</code>}
                      {!showCodes && <span className="sr-only"> ({entry.code})</span>}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      ) : <p className="rounded-xl border border-adm-line bg-adm-side p-3 text-sm text-adm-muted">No operational permissions.</p>}
    </section>
  );
}

export function StaffAccountAction({ icon: Icon, tone = 'neutral', children, ...props }) {
  const colors = tone === 'danger'
    ? 'border-adm-red/25 bg-adm-red-bg/50 text-adm-red hover:bg-adm-red-bg'
    : tone === 'warning'
      ? 'border-adm-orange/25 bg-adm-amber-bg/40 text-adm-orange hover:bg-adm-amber-bg'
      : 'border-adm-line bg-adm-side text-white hover:bg-adm-chip';
  return (
    <button {...props} type="button"
      className={'inline-flex min-h-11 items-center justify-center gap-2 rounded-lg border px-3 py-2 text-sm font-medium transition-colors disabled:opacity-50 ' + colors + ' ' + focus}>
      {Icon && <Icon size={16} className="shrink-0" aria-hidden="true" />}
      <span>{children}</span>
    </button>
  );
}

export default function StaffAccountDetailsDialog({ resource, retry, onClose, children }) {
  const record = resource.data;
  return (
    <Dialog id="staff-management-dialog" labelledBy="staff-detail-title" onDismiss={onClose}
      className="inset-0 m-auto max-h-[calc(100dvh_-_2rem)] w-[min(44rem,calc(100%_-_2rem))] overflow-y-auto overscroll-contain rounded-2xl shadow-2xl backdrop:backdrop-blur-sm">
      <div className="overflow-hidden rounded-2xl border border-adm-line bg-adm-card">
        <header className="flex items-start gap-3 border-b border-adm-line bg-gradient-to-br from-adm-lime/8 to-transparent p-4 sm:gap-4 sm:p-6">
          <div className="grid size-12 shrink-0 place-items-center rounded-xl border border-adm-lime/25 bg-adm-lime/10 text-lg font-bold text-adm-lime sm:size-16 sm:text-2xl" aria-hidden="true">
            {initials(record?.name) || <UserRound size={24} />}
          </div>
          <div className="min-w-0 flex-1">
            <h2 id="staff-detail-title" className="break-words text-lg font-semibold leading-tight sm:text-2xl">
              {record?.name ?? 'Staff account'}
            </h2>
            {record && <>
              <p className="mt-1 break-all text-xs text-adm-muted sm:text-sm">{record.email}</p>
              <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                <span className={'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-semibold ' + (statusStyles[record.status] ?? 'border-adm-line text-adm-muted')}>
                  <span aria-hidden="true" className="size-1.5 rounded-full bg-current" />
                  {statusLabels[record.status] ?? record.status}
                </span>
                {record.setupPending && <span className="inline-flex items-center gap-1 rounded-full border border-adm-orange/25 bg-adm-amber-bg px-2.5 py-1 text-xs font-medium text-adm-orange">
                  <LockKeyhole size={12} aria-hidden="true" /> Setup pending
                </span>}
                {record.protected && <span className="rounded-full border border-adm-line bg-adm-side px-2.5 py-1 text-xs text-adm-muted">Protected account</span>}
              </div>
            </>}
          </div>
          <button type="button" data-dialog-focus aria-label="Close" onClick={onClose}
            className={'grid size-10 shrink-0 place-items-center rounded-lg border border-adm-line bg-adm-side text-adm-muted hover:bg-adm-chip hover:text-white ' + focus}>
            <X size={19} aria-hidden="true" />
          </button>
        </header>
        <div className="space-y-5 p-4 sm:p-6">
          <ResourceState {...resource} retry={retry}>
            {record && <>
              <dl className="grid gap-x-5 gap-y-4 rounded-xl border border-adm-line bg-adm-side p-4 sm:grid-cols-2">
                <DetailField label="Employee code">{record.employeeCode}</DetailField>
                <DetailField label="Assigned roles">
                  {record.roles?.length ? <span className="flex flex-wrap gap-1.5">
                    {record.roles.map(role => (
                      <span key={role.id ?? role.code} className="rounded-md border border-adm-line bg-adm-card px-2 py-1 text-xs font-medium">
                        {role.name ?? role.code}{role.active ? '' : ' (inactive)'}
                      </span>
                    ))}
                  </span> : 'None'}
                </DetailField>
                {record.phone && <DetailField label="Phone">{record.phone}</DetailField>}
                {record.joinedDate && <DetailField label="Joined date">{record.joinedDate}</DetailField>}
              </dl>
              <Permissions permissions={record.permissions ?? []} />
            </>}
          </ResourceState>
        </div>
        {record && !resource.error && children && <footer className="border-t border-adm-line bg-adm-side/60 p-4 sm:p-6">
          {children}
        </footer>}
      </div>
    </Dialog>
  );
}
