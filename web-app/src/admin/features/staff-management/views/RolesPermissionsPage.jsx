import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useManagementApi, useManagementResource } from '../viewmodels/useStaffManagement';
import { action, field, primary, ResourceState, ManagementDialog, ReasonField, EffectivePermissions } from './ManagementFields';

const labels = { implemented:'Implemented',reserved:'Reserved',policy_pending:'Policy approval required',protected:'Protected Admin',retired:'Retired' };

function PermissionPicker({ catalogue, value, onChange, readOnly }) {
  const [search, setSearch] = useState('');
  const term = search.trim().toLowerCase();
  const visible = catalogue.filter(item => [item.code,item.name,item.module,item.resource].some(part => part.toLowerCase().includes(term)));
  const groups = Map.groupBy(visible, item => item.module + ' / ' + item.resource.replaceAll('_',' '));
  return <fieldset className="space-y-3">
    <legend className="mb-1 font-semibold">Permission catalogue</legend>
    <input className={field} aria-label="Search permissions" placeholder="Search permissions" value={search} onChange={event => setSearch(event.target.value)} />
    <div className="portal-scrollbar max-h-60 space-y-4 overflow-y-auto rounded-lg border border-adm-line p-3">
      {!visible.length && <p className="text-sm text-adm-muted">No permissions match.</p>}
      {[...groups].map(([group,items]) => <div key={group} className="space-y-2">
        <h3 className="text-xs font-semibold uppercase tracking-wide text-adm-muted">{group}</h3>
        {items.map(item => <label key={item.code} className="grid grid-cols-[auto_1fr] gap-2 text-sm">
          <input type="checkbox" className="mt-1 self-start" checked={value.includes(item.code)} disabled={readOnly || !item.assignable}
            onChange={event => onChange(event.target.checked ? [...value,item.code] : value.filter(code => code !== item.code))} />
          <span><span className="block font-medium">{item.name}</span>
            <span className="block break-words text-xs text-adm-muted">{item.code} · {labels[item.classification]}</span>
          </span>
        </label>)}
      </div>)}
    </div>
  </fieldset>;
}

export default function RolesPermissionsPage() {
  const api = useManagementApi();
  const [revision, update] = useState(0);
  const reload = () => update(value => value + 1);
  const [selected, setSelected] = useState(null);
  const [member, setMember] = useState(null);
  const [mode, setMode] = useState(null);
  const [permissions, setPermissions] = useState([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const roles = useManagementResource(api,'/roles',undefined,revision);
  const catalogue = useManagementResource(api,'/permissions',undefined,revision);
  const detail = useManagementResource(api,selected ? '/roles/' + selected : null,undefined,revision);
  const person = useManagementResource(api,member ? '/staff/' + member : null,undefined,revision);
  const role = detail.data;

  function open(next) {
    setError('');
    setPermissions(next === 'edit' ? role.permissions : []);
    setMode(next);
  }

  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    setError('');
    const data = new FormData(event.currentTarget);
    try {
      if (mode === 'deactivate') {
        await api('/roles/' + selected + '/deactivate',{method:'POST',data:{version:role.version,reason:data.get('reason')}});
      } else {
        const payload = { name:data.get('name'),description:data.get('description') };
        const changed = mode === 'create' || permissions.length !== role.permissions.length
          || permissions.some(code => !role.permissions.includes(code));
        if (changed) {
          if (permissions.some(code => !catalogue.data.some(item => item.code === code && item.assignable))) {
            throw new Error('This role has permissions outside the editable catalogue. Reload and review its grants.');
          }
          payload.permissions = permissions;
        }
        if (mode === 'create') {
          const created = await api('/roles',{method:'POST',data:{...payload,code:data.get('code')}});
          setSelected(created.id);
        } else {
          await api('/roles/' + selected,{method:'PATCH',data:{...payload,version:role.version}});
        }
      }
      setMode(null);
      reload();
    } catch (failure) {
      setError(failure.message);
    } finally {
      setBusy(false);
    }
  }

  return <section className="space-y-5">
    <header className="flex flex-wrap items-center justify-between gap-3">
      <div><h1 className="text-2xl font-bold">Roles &amp; Permissions</h1><p className="mt-1 text-sm text-adm-muted">Manage operational roles and their approved grants.</p></div>
      <button className={primary} disabled={!catalogue.data} onClick={() => open('create')}>Create custom role</button>
    </header>
    <ResourceState {...roles} retry={reload}>
      {roles.data?.length ? <div className="overflow-x-auto rounded-xl border border-adm-line bg-adm-card">
        <table className="w-full text-left text-sm"><thead><tr className="border-b border-adm-line text-adm-muted">
          <th className="p-3">Role</th><th className="p-3">Code</th><th className="p-3">Status</th>
        </tr></thead>
        <tbody>{roles.data.map(item => <tr key={item.id} className="border-b border-adm-line last:border-0">
          <td className="p-3"><button className="text-left font-semibold text-adm-lime underline" onClick={() => setSelected(item.id)}>{item.name}</button></td>
          <td className="p-3">{item.code}</td><td className="p-3">{item.active ? 'Active' : 'Inactive'}{item.protected ? ' · Protected' : ''}</td>
        </tr>)}</tbody></table>
      </div> : <p className="text-adm-muted">No roles available.</p>}
    </ResourceState>
    {selected && !mode && !member && <ManagementDialog title={role?.name ?? 'Role details'} onClose={() => setSelected(null)}>
      <ResourceState {...detail} retry={reload}>
        {role && <>
          <p className="text-sm text-adm-muted">{role.code} · {role.active ? 'Active' : 'Inactive'}{role.protected ? ' · Protected' : ''}</p>
          {role.description && <p className="text-sm">{role.description}</p>}
          <ResourceState {...catalogue} retry={reload}>
            {catalogue.data && <PermissionPicker catalogue={catalogue.data} value={role.permissions} readOnly />}
          </ResourceState>
          <section className="space-y-2"><h3 className="font-semibold">Assigned Staff</h3>
            {role.members.length ? <ul className="space-y-1">{role.members.map(item =>
              <li key={item.id}><button className="text-sm text-adm-lime underline" onClick={() => setMember(item.id)}>{item.name}</button> · {item.status}</li>
            )}</ul> : <p className="text-sm text-adm-muted">No Staff assigned.</p>}
          </section>
          {!role.protected && role.active && <div className="flex flex-wrap gap-2">
            <button className={action} disabled={!catalogue.data} onClick={() => open('edit')}>Edit role and grants</button>
            <button className={action + ' text-adm-red'} onClick={() => open('deactivate')}>Deactivate role</button>
          </div>}
        </>}
      </ResourceState>
    </ManagementDialog>}
    {member && <ManagementDialog title={person.data?.name ?? 'Assigned Staff'} onClose={() => setMember(null)}>
      <ResourceState {...person} retry={reload}>{person.data && <EffectivePermissions permissions={person.data.permissions} />}</ResourceState>
      <Link className="text-adm-lime underline" to="/admin/staff">Open Staff Management</Link>
    </ManagementDialog>}
    {mode && <ManagementDialog title={mode === 'create' ? 'Create custom role' : mode === 'edit' ? 'Edit role and grants' : 'Deactivate role'} onClose={() => setMode(null)} busy={busy}>
      <form className="space-y-4" onSubmit={submit}>
        {mode === 'deactivate' ? <><p className="text-sm">Deactivate {role?.name} and remove its effective permissions from assigned Staff.</p><ReasonField /></> : <>
          {mode === 'create' && <label className="block space-y-1 text-sm"><span>Role code</span><input className={field} name="code" data-dialog-focus required minLength={3} maxLength={63} pattern="[A-Z][A-Z0-9_]*" /></label>}
          <label className="block space-y-1 text-sm"><span>Role name</span><input className={field} name="name" defaultValue={mode === 'edit' ? role?.name : ''} minLength={2} maxLength={120} required /></label>
          <label className="block space-y-1 text-sm"><span>Description</span><textarea className={field} name="description" defaultValue={mode === 'edit' ? role?.description : ''} maxLength={1000} /></label>
          <PermissionPicker catalogue={catalogue.data ?? []} value={permissions} onChange={setPermissions} />
        </>}
        {error && <p role="alert" className="text-sm text-adm-red">{error}</p>}
        <button className={primary} disabled={busy}>{busy ? 'Saving…' : mode === 'deactivate' ? 'Confirm deactivation' : 'Save role'}</button>
      </form>
    </ManagementDialog>}
  </section>;
}
