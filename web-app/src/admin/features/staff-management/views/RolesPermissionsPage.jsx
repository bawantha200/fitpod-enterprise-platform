import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useManagementApi, useManagementResource } from '../viewmodels/useStaffManagement';
import { action, primary, ResourceState, ManagementDialog, ReasonField, EffectivePermissions } from './ManagementFields';

import PermissionPicker from './PermissionPicker';
import RoleEditorDialog from './RoleEditorDialog';

export default function RolesPermissionsPage() {
  const api = useManagementApi();
  const [revision, update] = useState(0);
  const reload = () => update(value => value + 1);
  const [selected, setSelected] = useState(null);
  const [member, setMember] = useState(null);
  const [mode, setMode] = useState(null);
  const [editingRole, setEditingRole] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const roles = useManagementResource(api,'/roles',undefined,revision);
  const catalogue = useManagementResource(api,'/permissions',undefined,revision);
  const detail = useManagementResource(api,selected ? '/roles/' + selected : null,undefined,revision);
  const person = useManagementResource(api,member ? '/staff/' + member : null,undefined,revision);
  const role = detail.data;

  function open(next) {
    setError('');
    setEditingRole(next === 'edit' ? role : null);
    setMode(next);
  }

  async function saveRole(payload) {
    if (mode === 'create') {
      const created = await api('/roles', { method: 'POST', data: payload });
      setSelected(created.id);
    } else {
      await api('/roles/' + editingRole.id, { method: 'PATCH', data: payload });
    }
    setMode(null);
    reload();
  }

  async function deactivate(event) {
    event.preventDefault();
    setBusy(true);
    setError('');
    const { reason } = Object.fromEntries(new FormData(event.currentTarget));
    try {
      await api('/roles/' + selected + '/deactivate', { method: 'POST', data: { version: role.version, reason } });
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
    {!catalogue.data && <ResourceState {...catalogue} retry={reload} />}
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
    {(mode === 'create' || mode === 'edit') && <RoleEditorDialog
      role={editingRole} catalogue={catalogue.data ?? []} onClose={() => setMode(null)} onSave={saveRole} />}
    {mode === 'deactivate' && <ManagementDialog title="Deactivate role" onClose={() => setMode(null)} busy={busy}>
      <form className="space-y-4" onSubmit={deactivate}>
        <p className="text-sm">Deactivate {role?.name} and remove its effective permissions from assigned Staff.</p>
        <ReasonField />
        {error && <p role="alert" className="text-sm text-adm-red">{error}</p>}
        <button className={primary} disabled={busy}>{busy ? 'Saving...' : 'Confirm deactivation'}</button>
      </form>
    </ManagementDialog>}
  </section>;
}
