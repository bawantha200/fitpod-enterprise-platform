import { accountRoles } from './accountIdentityFormat';

export function AccountBadges({ user }) {
  const status = user.accountStatus ?? (user.role ? 'ACTIVE' : '');
  const label = status ? status[0] + status.slice(1).toLowerCase().replaceAll('_', ' ') : 'Unavailable';
  const roles = accountRoles(user);
  return (
    <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
      <span className={'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 font-medium '
        + (status === 'ACTIVE' ? 'border-adm-lime/25 bg-adm-lime/10 text-adm-lime' : 'border-adm-line bg-adm-chip text-adm-muted')}>
        <span className="size-1.5 rounded-full bg-current" aria-hidden="true" />
        <span className="sr-only">Account status: </span>{label}
      </span>
      {roles.map(role => <span key={role.code} className="max-w-full wrap-anywhere rounded-full border border-adm-line bg-adm-chip px-2.5 py-1 text-adm-muted">{role.label}</span>)}
      {!roles.length && <span className="text-adm-muted">No assigned roles</span>}
    </div>
  );
}
