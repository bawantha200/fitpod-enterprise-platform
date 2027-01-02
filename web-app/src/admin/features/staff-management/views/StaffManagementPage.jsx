import { useState, useRef } from 'react';
import { Ban, Check, Coffee, Copy, KeyRound, LockKeyhole, Package, Pencil, ShieldCheck, UserCheck, UserRound, UserX } from 'lucide-react';
import { useAdminSession } from '../../../auth/adminSessionContext';
import { hasAdminPermission } from '../../../auth/adminPermissions';
import { useManagementApi, useManagementResource } from '../viewmodels/useStaffManagement';
import { action, field, primary, ResourceState, ManagementDialog, ReasonField } from './ManagementFields';
import StaffAccountDetailsDialog, { StaffAccountAction } from './StaffAccountDetailsDialog';

const control = field + ' min-h-11';
const labelStyle = 'block min-w-0 space-y-1.5 text-sm';

function ProfileFields({ account }) {
  return (
    <section className="space-y-4 rounded-xl border border-adm-line bg-adm-side p-4" aria-labelledby="staff-profile-fields">
      <div className="flex items-center gap-2">
        <UserRound size={18} className="shrink-0 text-adm-lime" aria-hidden="true" />
        <h3 id="staff-profile-fields" className="text-sm font-semibold">Personal information</h3>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <label className={labelStyle + ' sm:col-span-2'}><span>Full name</span>
          <input className={control} name="name" data-dialog-focus defaultValue={account?.name} required minLength={2} maxLength={150} />
        </label>
        {!account && <>
          <label className={labelStyle + ' sm:col-span-2'}><span>Email address</span>
            <input className={control} name="email" type="email" required maxLength={255} />
          </label>
          <label className={labelStyle}><span>Employee code</span>
            <input className={control} name="employeeCode" required maxLength={50} pattern="[A-Za-z0-9](?:[A-Za-z0-9_]|-)*" />
          </label>
        </>}
        <label className={labelStyle}><span>Phone <span className="text-xs text-adm-muted">(optional)</span></span>
          <input className={control} name="phone" type="tel" defaultValue={account?.phone ?? ''} maxLength={25} />
        </label>
        <label className={labelStyle}><span>Joined date <span className="text-xs text-adm-muted">(optional)</span></span>
          <input className={control} name="joinedDate" type="date" defaultValue={account?.joinedDate ?? ''} />
        </label>
      </div>
    </section>
  );
}

function AccountSummary({ account }) {
  if (!account) return null;
  const initials = (account.name ?? '').trim().split(/\s+/).filter(Boolean)
    .slice(0, 2).map(part => [...part][0]).join('').toLocaleUpperCase();
  return (
    <div className="flex min-w-0 items-center gap-3 rounded-xl border border-adm-line bg-adm-side p-3">
      <div className="grid size-11 shrink-0 place-items-center rounded-xl border border-adm-lime/20 bg-adm-lime/10 font-semibold text-adm-lime" aria-hidden="true">
        {initials || <UserRound size={20} />}
      </div>
      <div className="min-w-0 flex-1">
        <p className="break-words text-sm font-semibold">{account.name}</p>
        <p className="mt-0.5 break-all text-xs text-adm-muted">{account.email}</p>
        {account.employeeCode && <p className="mt-1 break-words text-xs text-adm-muted">{account.employeeCode}</p>}
      </div>
    </div>
  );
}

const editorPresentation = {
  create: { label: 'Create account', busyLabel: 'Creating…' },
  profile: { label: 'Save details', busyLabel: 'Saving…' },
  roles: { label: 'Save roles', busyLabel: 'Saving…' },
  setup: { label: 'Issue setup code', busyLabel: 'Issuing…', icon: KeyRound, heading: 'Replace the setup code',
    description: 'The previous setup code will stop working. The new code is valid for 15 minutes.' },
  reset: { label: 'Reset password', busyLabel: 'Resetting…', icon: LockKeyhole, heading: 'Replace the existing password',
    description: 'The current password stops working immediately and existing sessions are revoked. Share the new one-time setup code privately with the verified Staff member.', tone: 'warning' },
  ACTIVE: { label: 'Reactivate account', busyLabel: 'Reactivating…', icon: UserCheck, heading: 'Restore account access',
    description: 'This Staff member will be able to log in again, subject to their assigned permissions.' },
  SUSPENDED: { label: 'Suspend account', busyLabel: 'Suspending…', icon: Ban, heading: 'Temporarily restrict access',
    description: 'The Staff member will not be able to access the Staff Portal while suspended. Unused setup codes are invalidated.', tone: 'warning' },
  DEACTIVATED: { label: 'Deactivate account', busyLabel: 'Deactivating…', icon: UserX, heading: 'Permanently disable this account',
    description: 'The account will become read-only and cannot be reactivated through Staff Management. Unused setup codes are invalidated.', tone: 'danger' },
};

function ActionNotice({ presentation }) {
  const Icon = presentation.icon;
  const tone = presentation.tone === 'danger' ? 'border-adm-red/30 bg-adm-red/10 text-adm-red'
    : presentation.tone === 'warning' ? 'border-amber-500/30 bg-amber-500/10 text-amber-400'
      : 'border-adm-lime/20 bg-adm-lime/5 text-adm-lime';
  return (
    <div className={'flex min-w-0 items-start gap-3 rounded-xl border p-4 ' + tone}>
      <Icon size={21} className="mt-0.5 shrink-0" aria-hidden="true" />
      <div className="min-w-0 space-y-1">
        <p className="text-sm font-semibold">{presentation.heading}</p>
        <p className="text-sm leading-relaxed text-adm-muted">{presentation.description}</p>
      </div>
    </div>
  );
}

function SetupCodePanel({ setup, onDone }) {
  const [copyState, setCopyState] = useState('');
  async function copyCode() {
    try {
      await navigator.clipboard.writeText(setup.code);
      setCopyState('Copied to clipboard.');
    } catch {
      setCopyState('Copy unavailable. Select the code and copy it manually.');
    }
  }
  return (
    <div className="space-y-4">
      <div className="flex items-start gap-3 rounded-xl border border-adm-lime/20 bg-adm-lime/5 p-4">
        <span className="grid size-10 shrink-0 place-items-center rounded-full bg-adm-lime/10 text-adm-lime" aria-hidden="true"><Check size={20} /></span>
        <div className="min-w-0">
          <p className="font-semibold">Setup code ready</p>
          <p className="mt-1 text-sm leading-relaxed text-adm-muted">The verified Staff member can choose a password from the Staff Login page. The code expires in 15 minutes.</p>
        </div>
      </div>
      <div className="space-y-3 rounded-xl border border-adm-line bg-adm-side p-4">
        <p className="text-xs font-medium text-adm-muted">One-time setup code</p>
        <output aria-label="Staff setup code" className="block select-all break-all rounded-lg border border-adm-line bg-adm-card p-3 font-mono text-sm leading-relaxed text-adm-lime">{setup.code}</output>
        <button type="button" className={action + ' inline-flex min-h-11 w-full items-center justify-center gap-2'} onClick={copyCode}>
          <Copy size={16} aria-hidden="true" /> Copy code
        </button>
        <p role="status" className="break-words text-xs text-adm-muted">{copyState}</p>
      </div>
      <div className="flex items-start gap-2 text-xs leading-relaxed text-adm-muted">
        <LockKeyhole size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
        Share this code privately with the verified account owner. Do not post it in public chats or logs.
      </div>
      <div className="flex justify-end border-t border-adm-line pt-4">
        <button type="button" className={primary + ' min-h-11 w-full px-6 sm:w-auto'} onClick={onDone}>Done</button>
      </div>
    </div>
  );
}

const rolePresentation = {
  CAFE_OPERATOR: { name: 'Café Operator', icon: Coffee },
  CAFE_STAFF: { name: 'Café Staff', icon: Coffee },
  INVENTORY_OPERATOR: { name: 'Inventory Operator', icon: Package },
};

function RoleFields({ roles, assigned = [], busy, error, retry }) {
  const [selectedIds, setSelectedIds] = useState(() => new Set(assigned.map(role => role.id)));
  const available = (roles ?? []).filter(role => role.assignable ?? (role.active && !role.protected));
  const selectedCount = available.filter(role => selectedIds.has(role.id)).length;

  function toggleRole(id, checked) {
    setSelectedIds(current => {
      const next = new Set(current);
      if (checked) next.add(id);
      else next.delete(id);
      return next;
    });
  }

  return (
    <fieldset disabled={busy} className="min-w-0 space-y-3 disabled:opacity-70">
      <legend className="sr-only">Operational roles</legend>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-medium">Select operational roles</p>
        {roles && <span className="rounded-full border border-adm-lime/20 bg-adm-lime/10 px-2.5 py-1 text-xs font-semibold tabular-nums text-adm-lime">
          {selectedCount} selected
        </span>}
      </div>
      {error ? <div role="alert" className="rounded-xl border border-adm-line bg-adm-side p-3 text-sm">
        <p className="text-adm-muted">{error}</p>
        <button type="button" className={action + ' mt-2'} onClick={retry}>Retry</button>
      </div> : !roles ? <p role="status" className="text-sm text-adm-muted">Loading roles…</p>
        : !available.length ? <p className="rounded-xl border border-adm-line bg-adm-side p-3 text-sm text-adm-muted">No assignable roles.</p>
          : <div className="space-y-2">
            {available.map((role, index) => {
              const selected = selectedIds.has(role.id);
              const presentation = rolePresentation[role.code];
              const Icon = presentation?.icon ?? ShieldCheck;
              const displayName = role.name && role.name !== role.code ? role.name : presentation?.name ?? role.name ?? role.code;
              return (
                <label key={role.id}
                  className={'flex min-w-0 cursor-pointer items-center gap-3 rounded-xl border p-3 transition-colors sm:p-3.5 focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-adm-lime '
                    + (selected ? 'border-adm-lime/55 bg-adm-lime/8' : 'border-adm-line bg-adm-side hover:border-adm-muted/60 hover:bg-adm-chip')}>
                  <input type="checkbox" name="roleIds" value={role.id} checked={selected}
                    onChange={event => toggleRole(role.id, event.target.checked)}
                    data-dialog-focus={index === 0 ? true : undefined} className="sr-only" />
                  <span className={'grid size-10 shrink-0 place-items-center rounded-lg border '
                    + (selected ? 'border-adm-lime/25 bg-adm-lime/10 text-adm-lime' : 'border-adm-line bg-adm-card text-adm-muted')} aria-hidden="true">
                    <Icon size={19} />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block break-words text-sm font-semibold">{displayName}</span>
                    <span className="mt-1 block break-all font-mono text-xs text-adm-muted">{role.code}</span>
                  </span>
                  <span className={'grid size-5 shrink-0 place-items-center rounded-md border transition-colors '
                    + (selected ? 'border-adm-lime bg-adm-lime text-black' : 'border-adm-muted/60 bg-adm-card')} aria-hidden="true">
                    {selected && <Check size={14} strokeWidth={3} />}
                  </span>
                </label>
              );
            })}
          </div>}
    </fieldset>
  );
}

export default function StaffManagementPage() {
  const api = useManagementApi();
  const { snapshot: { user } } = useAdminSession();
  const canReset = user?.role === 'SUPER_ADMIN' && hasAdminPermission(user, 'security.manage')
    && hasAdminPermission(user, 'staff_accounts.manage');
  const submitting = useRef(false);
  const [revision, update] = useState(0);
  const reload = () => update(value => value + 1);
  const [filters, setFilters] = useState({ search:'', status:'', role:'', page:1 });
  const [search, setSearch] = useState('');
  const [detail, setDetail] = useState(null);
  const [editor, setEditor] = useState(null);
  const [setup, setSetup] = useState(null);
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState('');
  const accounts = useManagementResource(api, '/staff', filters, revision);
  const roles = useManagementResource(api, '/roles', undefined, revision);
  const account = useManagementResource(api, detail ? '/staff/' + detail : null, undefined, revision);
  const record = account.data;
  const edit = mode => { setFormError(''); setEditor(mode); };
  const changeFilter = (key,value) => setFilters(current => ({...current,[key]:value,page:1}));

  async function submit(event) {
    event.preventDefault();
    if (submitting.current) return;
    submitting.current = true;
    setBusy(true);
    setFormError('');
    const form = new FormData(event.currentTarget);
    const profile = () => Object.fromEntries(['name','phone','joinedDate'].map(key => [key,form.get(key)]));
    try {
      if (editor === 'create') {
        const result = await api('/staff',{method:'POST',data:{...profile(),email:form.get('email'),employeeCode:form.get('employeeCode'),roleIds:form.getAll('roleIds')}});
        setSetup(result.setup);
        setDetail(result.account.id);
      } else if (editor === 'profile') {
        await api('/staff/' + detail,{method:'PATCH',data:{...profile(),version:record.version}});
      } else if (editor === 'roles') {
        await api('/staff/' + detail + '/roles',{method:'PUT',data:{roleIds:form.getAll('roleIds'),version:record.version}});
      } else if (editor === 'setup') {
        setSetup(await api('/staff/' + detail + '/setup',{method:'POST'}));
      } else if (editor === 'reset') {
        setSetup(await api('/staff/' + detail + '/password-reset',{method:'POST',
          data:{version:record.version,reason:form.get('reason')}}));
      } else {
        await api('/staff/' + detail + '/status',{method:'POST',data:{status:editor,reason:form.get('reason'),version:record.version}});
      }
      setEditor(null);
      reload();
    } catch (error) {
      setFormError(error.message);
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }

  const dialogTitle = { create:'Create Staff account',profile:'Edit Staff details',roles:'Assign operational roles',
    SUSPENDED:'Suspend Staff account',ACTIVE:'Reactivate Staff account',DEACTIVATED:'Deactivate Staff account',setup:'Issue new setup code',reset:'Reset Staff password' };
  const editable = record && !record.protected && record.status !== 'DEACTIVATED';
  return <section className="space-y-5">
    <header className="flex flex-wrap items-center justify-between gap-3">
      <div><h1 className="text-2xl font-bold">Staff Management</h1><p className="mt-1 text-sm text-adm-muted">Manage Staff accounts and operational access.</p></div>
      <button type="button" className={primary} disabled={!roles.data} onClick={() => edit('create')}>Create Staff account</button>
    </header>
    <form className="grid gap-2 sm:grid-cols-[2fr_auto_1fr_1fr]" onSubmit={event => { event.preventDefault(); changeFilter('search',search); }}>
      <input className={field} aria-label="Search Staff" placeholder="Search name, email or employee code" value={search} onChange={event => setSearch(event.target.value)} />
      <button className={action}>Search</button>
      <select className={field} aria-label="Account status" value={filters.status} onChange={event => changeFilter('status',event.target.value)}>
        <option value="">All statuses</option><option value="ACTIVE">Active</option><option value="SUSPENDED">Suspended</option><option value="DEACTIVATED">Deactivated</option>
      </select>
      <select className={field} aria-label="Filter by role" value={filters.role} onChange={event => changeFilter('role',event.target.value)}>
        <option value="">All roles</option>{roles.data?.map(role => <option key={role.id} value={role.id}>{role.name}</option>)}
      </select>
    </form>
    <ResourceState {...accounts} retry={reload}>
      {accounts.data?.accounts.length ? <div className="overflow-x-auto rounded-xl border border-adm-line bg-adm-card">
        <table className="w-full text-left text-sm">
          <thead><tr className="border-b border-adm-line text-adm-muted"><th className="p-3">Name</th><th className="p-3">Employee code</th><th className="p-3">Status</th></tr></thead>
          <tbody>{accounts.data.accounts.map(item => <tr key={item.id} className="border-b border-adm-line last:border-0">
            <td className="p-3"><button className="text-left font-semibold text-adm-lime underline" onClick={() => setDetail(item.id)}>{item.name}</button><div className="text-xs text-adm-muted">{item.email}</div></td>
            <td className="p-3">{item.employeeCode}</td><td className="p-3">{item.status}{item.protected ? ' · Protected' : ''}</td>
          </tr>)}</tbody>
        </table>
      </div> : <p className="text-adm-muted">No Staff accounts match your filters.</p>}
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <button className={action} disabled={filters.page === 1} onClick={() => setFilters(value => ({...value,page:value.page - 1}))}>Previous</button>
        <span className="text-sm">Page {filters.page}</span>
        <button className={action} disabled={!accounts.data || filters.page * 20 >= accounts.data.total} onClick={() => setFilters(value => ({...value,page:value.page + 1}))}>Next</button>
      </div>
    </ResourceState>
    {detail && !editor && !setup && <StaffAccountDetailsDialog resource={account} retry={reload} onClose={() => setDetail(null)}>
      {editable && <div className="space-y-4">
        <section aria-label="Manage Staff account">
          <h3 className="mb-2.5 text-xs font-semibold text-adm-muted">Manage account</h3>
          <div className="grid gap-2 sm:flex sm:flex-wrap">
            <StaffAccountAction icon={Pencil} onClick={() => edit('profile')}>Edit details</StaffAccountAction>
            <StaffAccountAction icon={ShieldCheck} onClick={() => edit('roles')}>Assign roles</StaffAccountAction>
            {record.setupPending && record.status === 'ACTIVE' && <StaffAccountAction icon={KeyRound} onClick={() => edit('setup')}>Issue setup code</StaffAccountAction>}
            {canReset && !record.setupPending && record.status === 'ACTIVE' && !record.roles.some(role => role.protected && role.code !== 'CAFE_STAFF')
              && <StaffAccountAction icon={LockKeyhole} onClick={() => edit('reset')}>Reset password</StaffAccountAction>}
          </div>
        </section>
        <section aria-label="Account access" className="border-t border-adm-line pt-3">
          <h3 className="mb-2.5 text-xs font-semibold text-adm-muted">Account access</h3>
          <div className="grid gap-2 sm:flex sm:flex-wrap">
            <StaffAccountAction icon={record.status === 'SUSPENDED' ? UserCheck : Ban} tone={record.status === 'SUSPENDED' ? 'neutral' : 'warning'}
              onClick={() => edit(record.status === 'SUSPENDED' ? 'ACTIVE' : 'SUSPENDED')}>{record.status === 'SUSPENDED' ? 'Reactivate' : 'Suspend'}</StaffAccountAction>
            <StaffAccountAction icon={UserX} tone="danger" onClick={() => edit('DEACTIVATED')}>Deactivate</StaffAccountAction>
          </div>
        </section>
      </div>}
    </StaffAccountDetailsDialog>}
    {editor && <ManagementDialog title={dialogTitle[editor]} onClose={() => setEditor(null)} busy={busy}>
      <form className="space-y-4" onSubmit={submit} aria-busy={busy}>
        <fieldset disabled={busy} className="min-w-0 space-y-4 disabled:opacity-70">
          {editor !== 'create' && <AccountSummary account={record} />}
          {(editor === 'create' || editor === 'profile') && <ProfileFields account={editor === 'profile' ? record : null} />}
          {(editor === 'create' || editor === 'roles') && <RoleFields key={editor + ':' + (detail ?? 'new') + ':' + (editor === 'roles' ? record?.version ?? 'loading' : '')}
            roles={roles.data} assigned={editor === 'roles' ? record?.roles : []}
            busy={busy} error={roles.error} retry={reload} />}
          {editorPresentation[editor].icon && <ActionNotice presentation={editorPresentation[editor]} />}
          {['ACTIVE','SUSPENDED','DEACTIVATED'].includes(editor) && <ReasonField />}
          {editor === 'reset' && <label className={labelStyle}><span>Reason</span>
            <select name="reason" className={control} required defaultValue="">
              <option value="">Choose a reason</option><option>Credential recovery</option><option>Suspected exposure</option>
            </select>
          </label>}
        </fieldset>
        {formError && <p role="alert" className="break-words rounded-lg border border-adm-red/30 bg-adm-red/10 px-3 py-2 text-sm text-adm-red">{formError}</p>}
        <div className="flex flex-col-reverse gap-2 border-t border-adm-line pt-4 sm:flex-row sm:justify-end">
          <button type="button" className={action + ' min-h-11 px-5'} disabled={busy} onClick={() => setEditor(null)}>Cancel</button>
          <button type="submit"
            className={'min-h-11 rounded-lg border px-5 py-2.5 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-adm-lime disabled:opacity-50 '
              + (editorPresentation[editor].tone === 'danger' ? 'border-adm-red/60 bg-adm-red/15 text-adm-red hover:bg-adm-red/25'
                : editorPresentation[editor].tone === 'warning' ? 'border-amber-400/50 bg-amber-400/15 text-amber-300 hover:bg-amber-400/25'
                  : 'border-adm-lime bg-adm-lime text-black hover:brightness-110')}
            disabled={busy || (['create','roles'].includes(editor) && !roles.data) || (editor !== 'create' && !record)}>
            {busy ? editorPresentation[editor].busyLabel : editorPresentation[editor].label}
          </button>
        </div>
      </form>
    </ManagementDialog>}
    {setup && <ManagementDialog title="One-time Staff setup code" onClose={() => setSetup(null)}>
      <SetupCodePanel setup={setup} onDone={() => setSetup(null)} />
    </ManagementDialog>}
  </section>;
}
