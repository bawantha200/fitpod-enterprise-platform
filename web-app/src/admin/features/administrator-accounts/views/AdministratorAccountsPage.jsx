import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useAdminSession } from '../../../auth/adminSessionContext';
import { hasAdminPermission } from '../../../auth/adminPermissions';
import { useManagementApi, useManagementResource } from '../../staff-management/viewmodels/useStaffManagement';
import { action, field, primary, ResourceState } from '../../staff-management/views/ManagementFields';
import AdministratorSetupDialog from './AdministratorSetupDialog';
import AdministratorLifecycleDialog from './AdministratorLifecycleDialog';
import AdministratorApprovals, { ApprovalRequestDialog } from './AdministratorApprovals';
import { availableLifecycleActions, lifecycleActions } from '../lifecyclePolicy';
import { approvalOperations, availableApprovalRequests } from '../approvalPolicy';

const root = '/admin/administrator-accounts';
const roles = { SUPER_ADMIN: 'Super Admin', SYSTEM_ADMIN: 'System Admin' };
const statuses = { ACTIVE: 'Active', SUSPENDED: 'Suspended', DEACTIVATED: 'Deactivated' };
const actions = {
  'admin.phase02.cutover': 'Administrator role migrated',
  'admin.operator_bootstrap': 'Operator provisioned account',
  'admin.role_changed': 'Protected role changed',
};
const setupActions = {
  'admin.system_created': 'System Admin created',
  'admin.setup_reissued': 'Setup link replaced',
  'admin.setup_completed': 'Account setup completed',
};
const lifecycleEvents = {
  'admin.profile_updated': 'Profile updated',
  'admin.suspended': 'Account suspended',
  'admin.reactivated': 'Account reactivated',
  'admin.reset_issued': 'Credential reset issued',
  'admin.reset_reissued': 'Credential reset replaced',
  'admin.reset_completed': 'Credential reset completed',
  'admin.sessions_revoked': 'Sessions revoked',
  'admin.password_changed': 'Password changed',
};
const approvalEvents = {
  'admin.approval_requested': 'Approval requested',
  'admin.approval_executed': 'Approval executed',
  'admin.approval_rejected': 'Approval rejected',
  'admin.approval_cancelled': 'Approval cancelled',
  'admin.approval_expired': 'Approval expired',
  'admin.approval_invalidated': 'Approval invalidated',
};
const deliveryLabels = { accepted: 'Accepted by email provider', failed: 'Delivery failed', unknown: 'Delivery could not be confirmed' };
const card = 'min-w-0 rounded-xl border border-adm-line bg-adm-card p-4';
const dateTime = new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeStyle: 'short' });

function formatDate(value) {
  return value ? dateTime.format(new Date(value)) : 'Unavailable';
}

function RoleStatus({ account }) {
  return <div className="flex flex-wrap gap-2 text-xs">
    <span className="rounded bg-adm-chip px-2 py-1">{roles[account.role]}</span>
    <span className={account.status === 'ACTIVE' ? 'rounded bg-adm-lime/10 px-2 py-1 text-adm-lime'
      : 'rounded border border-adm-line px-2 py-1 text-adm-muted'}>
      {account.reset ? 'Credential reset required' : account.setup && account.setup.status !== 'COMPLETE'
        ? 'Pending setup' : statuses[account.status] ?? 'Unknown status'}
    </span>
  </div>;
}

function Pagination({ page, hasNext, label, change }) {
  return <nav aria-label={label} className="flex flex-wrap items-center gap-2">
    <button type="button" className={action} disabled={page <= 1} onClick={() => change(page - 1)}>Previous</button>
    <span aria-live="polite" className="px-1 text-sm text-adm-muted">Page {page}</span>
    <button type="button" className={action} disabled={!hasNext || page >= 10000} onClick={() => change(page + 1)}>Next</button>
  </nav>;
}

function AdministratorDirectory({ setupEnabled }) {
  const api = useManagementApi();
  const navigate = useNavigate();
  const [creating, setCreating] = useState(false);
  const [revision, setRevision] = useState(0);
  const [query, setQuery] = useState({ search: '', role: '', status: '', page: 1 });
  const results = useManagementResource(api, '/administrator-accounts', query, revision);
  const change = fields => setQuery(previous => ({ ...previous, ...fields, page: 1 }));
  return <section aria-label="Administrator directory" className="space-y-4">
    {setupEnabled && <button type="button" className={primary} onClick={() => setCreating(true)}>Create Administrator</button>}
    {setupEnabled && creating && <AdministratorSetupDialog api={api} onClose={() => setCreating(false)}
      onSaved={account => navigate(root + '/' + account.id)} />}
    <form className={card + ' grid items-end gap-3 sm:grid-cols-2 xl:grid-cols-[minmax(0,2fr)_1fr_1fr_auto]'}
      onSubmit={event => {
        event.preventDefault();
        change({ search: new FormData(event.currentTarget).get('search').trim() });
      }}>
      <label className="min-w-0 space-y-1 text-sm">Search administrators
        <input name="search" type="search" maxLength={150} className={field} placeholder="Name, email or employee code" />
      </label>
      <label className="space-y-1 text-sm">Role
        <select className={field} value={query.role} onChange={event => change({ role: event.target.value })}>
          <option value="">All roles</option>
          {Object.entries(roles).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
      </label>
      <label className="space-y-1 text-sm">Status
        <select className={field} value={query.status} onChange={event => change({ status: event.target.value })}>
          <option value="">All statuses</option>
          {Object.entries(statuses).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
      </label>
      <button className={primary}>Search</button>
    </form>
    <ResourceState {...results} error={results.error && 'Could not load administrator accounts.'} retry={() => setRevision(value => value + 1)}>
      {results.data?.items.length ? <div className="grid gap-3 md:grid-cols-2 2xl:grid-cols-3">
        {results.data.items.map(account => <article key={account.id} className={card + ' flex flex-col gap-3'}>
          <h3 className="wrap-anywhere font-semibold"><Link className="text-adm-lime underline focus-visible:outline-2"
            to={root + '/' + account.id}>{account.name}</Link></h3>
          <RoleStatus account={account} />
          <dl className="space-y-1 text-sm">
            <div><dt className="text-xs text-adm-muted">Email</dt><dd className="wrap-anywhere">{account.email}</dd></div>
            <div><dt className="text-xs text-adm-muted">Employee code</dt><dd className="wrap-anywhere">{account.employeeCode ?? 'Unavailable'}</dd></div>
          </dl>
        </article>)}
      </div> : <p className="text-sm text-adm-muted">No administrator accounts match these filters.</p>}
      {results.data && <Pagination page={query.page} hasNext={results.data.hasNext} label="Administrator accounts pages"
        change={page => setQuery(previous => ({ ...previous, page }))} />}
    </ResourceState>
  </section>;
}

function AuditHistory({ id, hasSetup, hasLifecycle, hasApprovals }) {
  const api = useManagementApi();
  const [revision, setRevision] = useState(0);
  const [query, setQuery] = useState({ action: '', page: 1 });
  const audit = useManagementResource(api, '/administrator-accounts/' + id + '/audit', query, revision);
  const filters = { ...actions, ...(hasSetup && setupActions), ...(hasLifecycle && lifecycleEvents), ...(hasApprovals && approvalEvents) };
  return <section className={card + ' space-y-3'} aria-label="Administrator audit history">
    <div className="flex flex-wrap items-end justify-between gap-3">
      <h3 className="font-semibold">Audit history</h3>
      <label className="w-full space-y-1 text-sm sm:w-64">Event type
        <select className={field} value={query.action} onChange={event => setQuery({ page: 1, action: event.target.value })}>
          <option value="">All events</option>
          {Object.entries(filters).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
      </label>
    </div>
    <ResourceState {...audit} error={audit.error && 'Audit history is temporarily unavailable.'} retry={() => setRevision(value => value + 1)}>
      {audit.data?.items.length ? <ul className="divide-y divide-adm-line">
        {audit.data.items.map(event => <li key={event.correlationId} className="space-y-1 py-3 text-sm">
          <p className="font-medium">{filters[event.action]}</p>
          <time dateTime={event.occurredAt} className="text-adm-muted">{formatDate(event.occurredAt)}</time>
          <p className="wrap-anywhere text-xs text-adm-muted">Actor ID {event.actorId}</p>
          {event.reason && <p className="text-xs text-adm-muted">Reason {event.reason}</p>}
          {hasApprovals && event.approvalId && <Link className="text-xs text-adm-lime underline" to={root+'/approvals/'+event.approvalId}>
            {approvalOperations[event.operation]}
          </Link>}
          {Number.isInteger(event.revokedCount) && <p className="text-xs text-adm-muted">Sessions revoked {event.revokedCount}</p>}
        </li>)}
      </ul> : <p className="text-sm text-adm-muted">No audit events match this filter.</p>}
      {audit.data && <Pagination page={query.page} hasNext={audit.data.hasNext} label="Audit history pages"
        change={page => setQuery(previous => ({ ...previous, page }))} />}
    </ResourceState>
  </section>;
}

function AdministratorDetail({ id, capability }) {
  const api = useManagementApi();
  const { snapshot: { user } } = useAdminSession();
  const [revision, setRevision] = useState(0);
  const [reissuing, setReissuing] = useState(false);
  const [operation, setOperation] = useState(null);
  const [approvalOperation, setApprovalOperation] = useState(null);
  const [notice, setNotice] = useState('');
  const setupEnabled = capability?.enabled === true;
  const account = useManagementResource(api, '/administrator-accounts/' + id, undefined, revision);
  const available = account.data ? availableLifecycleActions(account.data, capability, user?.id) : [];
  const protectedActions = account.data ? availableApprovalRequests(account.data,capability,user?.id) : [];
  function reload() {
    setOperation(null);
    setRevision(value => value + 1);
  }
  return <section className="space-y-4">
    <Link className="inline-flex rounded text-sm text-adm-lime underline focus-visible:outline-2" to={root}>Back to administrator accounts</Link>
    {notice && <p role="status" className="text-sm">{notice}</p>}
    <ResourceState {...account} error={account.error && 'Could not load this administrator account.'} retry={() => setRevision(value => value + 1)}>
      {account.data && <>
        <div className={card + ' space-y-3'}>
          <h3 className="wrap-anywhere text-lg font-semibold">{account.data.name}</h3>
          <RoleStatus account={account.data} />
          {account.data.setup && <p className="text-sm text-adm-muted">
            {account.data.setup.status === 'EXPIRED' ? 'Setup link expired. ' : ''}
            {deliveryLabels[account.data.setup.delivery]}
          </p>}
          {account.data.reset && <p className="text-sm text-adm-muted">
            {account.data.reset.status === 'EXPIRED' ? 'Reset link expired. ' : ''}
            {deliveryLabels[account.data.reset.delivery]}
          </p>}
          {available.length > 0 && <div className="flex flex-wrap gap-2">
            {available.map(item => <button key={item} type="button" className={action} onClick={() => { setNotice(''); setOperation(item); }}>
              {item === 'reset' && account.data.reset ? 'Reissue credential reset' : lifecycleActions[item].label}
            </button>)}
          </div>}
          {capability?.approvals && account.data.id !== user?.id && account.data.eligibleApprovers < 2
            && <p className="text-sm text-adm-muted">Protected changes need two eligible Super Admins outside this account.</p>}
          {capability?.approvals && account.data.role === 'SUPER_ADMIN' && account.data.id !== user?.id && !capability.reset
            && <p className="text-sm text-adm-muted">Verified credential reset delivery is unavailable.</p>}
          {protectedActions.length > 0 && <div className="flex flex-wrap gap-2">
            {protectedActions.map(item => <button key={item} type="button" className={action} onClick={() => setApprovalOperation(item)}>
              {item === 'reset' && account.data.reset ? 'Request reset reissue' : 'Request: ' + approvalOperations[item]}
            </button>)}
          </div>}
          {available.includes('profile') && !capability.reset
            && <p className="text-sm text-adm-muted">Verified credential reset delivery is unavailable.</p>}
          {setupEnabled && account.data.setup && account.data.setup.status !== 'COMPLETE'
            && <button type="button" className={action} onClick={() => setReissuing(true)}>Reissue setup link</button>}
          <dl className="grid gap-3 text-sm sm:grid-cols-2">
            {[['Email', account.data.email], ['Employee code', account.data.employeeCode ?? 'Unavailable'],
              ['Created', formatDate(account.data.createdAt)], ['Last updated', formatDate(account.data.updatedAt)]].map(([label, value]) =>
              <div key={label} className="min-w-0"><dt className="text-xs text-adm-muted">{label}</dt><dd className="wrap-anywhere">{value}</dd></div>)}
          </dl>
        </div>
        {setupEnabled && reissuing && <AdministratorSetupDialog account={account.data} api={api}
          onClose={() => setReissuing(false)} onSaved={() => { setReissuing(false); setRevision(value => value + 1); }} />}
        {operation && available.includes(operation) && <AdministratorLifecycleDialog account={account.data} operation={operation}
          api={api} onClose={() => setOperation(null)} onReload={reload} onSaved={result => {
            setNotice(operation === 'reset' ? deliveryLabels[result.delivery]
              : operation === 'revoke-sessions' ? `Sessions revoked: ${result.revokedCount}.` : 'Administrator account updated.');
            reload();
          }} />}
        {approvalOperation && protectedActions.includes(approvalOperation) && <ApprovalRequestDialog account={account.data}
          operation={approvalOperation} onClose={() => setApprovalOperation(null)} />}
        {hasAdminPermission(user, 'audit_logs.read') && <AuditHistory key={id + ':' + revision} id={id}
          hasSetup={Boolean(account.data.setup)} hasLifecycle={Boolean(account.data.version)} hasApprovals={Boolean(capability?.approvals)} />}
      </>}
    </ResourceState>
  </section>;
}

export default function AdministratorAccountsPage({ approvals = false }) {
  const { id, approvalId } = useParams();
  const api = useManagementApi();
  const { snapshot: { user } } = useAdminSession();
  const allowed = user?.role === 'SUPER_ADMIN' && hasAdminPermission(user, 'security.manage');
  const capability = useManagementResource(api, allowed ? '/administrator-accounts/setup-capability' : null);
  const setupEnabled = capability.data?.enabled === true;
  return <section className="space-y-4">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 className="text-2xl font-bold">Administrator Accounts</h2>
      {approvals ? <Link className={action} to={root}>Account directory</Link>
        : capability.data?.approvals && <Link className={action} to={root+'/approvals'}>Administrative Approvals</Link>}
    </div>
    {approvals ? <AdministratorApprovals id={approvalId} capability={capability.data} actor={user?.id} />
      : id ? <AdministratorDetail key={id} id={id} capability={capability.data} /> : <AdministratorDirectory setupEnabled={setupEnabled} />}
  </section>;
}
