import { useState } from 'react';
import { useManagementApi, useManagementResource } from '../viewmodels/useStaffManagement';
import { action, field, primary, ResourceState, ManagementDialog, ReasonField, EffectivePermissions } from './ManagementFields';

function ProfileFields({ account }) {
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <label className="space-y-1 text-sm"><span>Name</span><input className={field} name="name" data-dialog-focus defaultValue={account?.name} required minLength={2} maxLength={150} /></label>
      {!account && <>
        <label className="space-y-1 text-sm"><span>Email address</span><input className={field} name="email" type="email" required maxLength={255} /></label>
        <label className="space-y-1 text-sm"><span>Employee code</span><input className={field} name="employeeCode" required maxLength={50} pattern="[A-Za-z0-9](?:[A-Za-z0-9_]|-)*" /></label>
      </>}
      <label className="space-y-1 text-sm"><span>Phone</span><input className={field} name="phone" type="tel" defaultValue={account?.phone ?? ''} maxLength={25} /></label>
      <label className="space-y-1 text-sm"><span>Joined date</span><input className={field} name="joinedDate" type="date" defaultValue={account?.joinedDate ?? ''} /></label>
    </div>
  );
}

function RoleFields({ roles, assigned = [] }) {
  const available = roles.filter(role => role.assignable ?? (role.active && !role.protected));
  return <fieldset className="space-y-1">
    <legend className="mb-2 font-semibold">Operational roles</legend>
    {!available.length && <p className="text-sm text-adm-muted">No assignable roles.</p>}
    {available.map(role => <label key={role.id} className="flex items-center gap-2 text-sm">
      <input type="checkbox" name="roleIds" value={role.id} defaultChecked={assigned.some(item => item.id === role.id)} />
      {role.name} <span className="text-xs text-adm-muted">{role.code}</span>
    </label>)}
  </fieldset>;
}

export default function StaffManagementPage() {
  const api = useManagementApi();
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
      } else {
        await api('/staff/' + detail + '/status',{method:'POST',data:{status:editor,reason:form.get('reason'),version:record.version}});
      }
      setEditor(null);
      reload();
    } catch (error) {
      setFormError(error.message);
    } finally {
      setBusy(false);
    }
  }

  const dialogTitle = { create:'Create Staff account',profile:'Edit Staff details',roles:'Assign operational roles',
    SUSPENDED:'Suspend Staff account',ACTIVE:'Reactivate Staff account',DEACTIVATED:'Deactivate Staff account',setup:'Issue new setup code' };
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
    {detail && !editor && !setup && <ManagementDialog title={record?.name ?? 'Staff account'} onClose={() => setDetail(null)}>
      <ResourceState {...account} retry={reload}>
        {record && <>
          <dl className="grid gap-2 text-sm sm:grid-cols-2">
            <div><dt className="text-adm-muted">Email</dt><dd className="break-all">{record.email}</dd></div>
            <div><dt className="text-adm-muted">Employee code</dt><dd>{record.employeeCode}</dd></div>
            <div><dt className="text-adm-muted">Status</dt><dd>{record.status}{record.protected ? ' · Protected' : ''}</dd></div>
            <div><dt className="text-adm-muted">Roles</dt><dd>{record.roles.map(role => role.name + (role.active ? '' : ' (inactive)')).join(', ') || 'None'}</dd></div>
          </dl>
          <EffectivePermissions permissions={record.permissions} />
          {editable && <div className="flex flex-wrap gap-2">
            <button className={action} onClick={() => edit('profile')}>Edit details</button>
            <button className={action} onClick={() => edit('roles')}>Assign roles</button>
            {record.setupPending && record.status === 'ACTIVE' && <button className={action} onClick={() => edit('setup')}>Issue setup code</button>}
            <button className={action} onClick={() => edit(record.status === 'SUSPENDED' ? 'ACTIVE' : 'SUSPENDED')}>{record.status === 'SUSPENDED' ? 'Reactivate' : 'Suspend'}</button>
            <button className={action + ' text-adm-red'} onClick={() => edit('DEACTIVATED')}>Deactivate</button>
          </div>}
        </>}
      </ResourceState>
    </ManagementDialog>}
    {editor && <ManagementDialog title={dialogTitle[editor]} onClose={() => setEditor(null)} busy={busy}>
      <form className="space-y-4" onSubmit={submit}>
        {(editor === 'create' || editor === 'profile') && <ProfileFields account={editor === 'profile' ? record : null} />}
        {(editor === 'create' || editor === 'roles') && <RoleFields roles={roles.data ?? []} assigned={editor === 'roles' ? record?.roles : []} />}
        {['ACTIVE','SUSPENDED','DEACTIVATED'].includes(editor) && <><p className="text-sm">Confirm the status change for {record?.name}.</p><ReasonField /></>}
        {editor === 'setup' && <p className="text-sm">A new code invalidates any prior setup code for this account.</p>}
        {formError && <p role="alert" className="text-sm text-adm-red">{formError}</p>}
        <button className={primary} disabled={busy}>{busy ? 'Saving…' : editor === 'create' ? 'Create account' : 'Confirm'}</button>
      </form>
    </ManagementDialog>}
    {setup && <ManagementDialog title="One-time Staff setup code" onClose={() => setSetup(null)}>
      <p className="text-sm">Give this code directly to the verified account owner. They can choose a password from the Staff sign-in page. The code expires in 15 minutes.</p>
      <output aria-label="Staff setup code" className="block break-all rounded-lg bg-adm-side p-3 font-mono text-adm-lime">{setup.code}</output>
      <button className={action} onClick={() => setSetup(null)}>Done</button>
    </ManagementDialog>}
  </section>;
}
