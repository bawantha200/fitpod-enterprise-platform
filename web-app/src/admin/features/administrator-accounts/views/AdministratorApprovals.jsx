import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useManagementApi, useManagementResource } from '../../staff-management/viewmodels/useStaffManagement';
import { ManagementDialog, ResourceState, action, field, primary } from '../../staff-management/views/ManagementFields';
import { approvalOperations, availableApprovalDecisions } from '../approvalPolicy';
import { lifecycleReasons, resetReasons } from '../lifecyclePolicy';

const root = '/admin/administrator-accounts';
const apiRoot = '/administrator-accounts/approvals';
const dates = new Intl.DateTimeFormat('en-GB', { dateStyle:'medium',timeStyle:'short' });
const decisions = { approve:'Approve and execute',reject:'Reject request',cancel:'Cancel request' };
const delivery = { accepted:'Accepted by email provider',failed:'Delivery failed',unknown:'Delivery could not be confirmed' };

export function ApprovalDialog({ title, description, onSubmit, onClose, reasons }) {
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState('');
  async function submit(event) {
    event.preventDefault();
    if (busy) return;
    const form = event.currentTarget;
    const values = new FormData(form);
    form.elements.password.value = '';
    setBusy(true);
    setError('');
    try { await onSubmit(values); }
    catch (failure) { setError(failure.message); }
    finally { setBusy(false); }
  }
  return <ManagementDialog title={title} onClose={onClose} busy={busy}>
    <form className="space-y-4" onSubmit={submit}>
      <p className="text-sm">{description}</p>
      {reasons && <label className="block space-y-1 text-sm">Reason
        <select name="reason" className={field} required autoFocus defaultValue="">
          <option value="">Select a reason</option>
          {reasons.map(reason => <option key={reason}>{reason}</option>)}
        </select>
      </label>}
      <label className="block space-y-1 text-sm">Confirm your current password
        <input name="password" className={field} type="password" autoComplete="current-password" autoFocus={!reasons} required />
      </label>
      {error && <p className="text-sm text-red-300" role="alert">{error}</p>}
      <button className={primary} disabled={busy}>{busy ? 'Submitting...' : title}</button>
    </form>
  </ManagementDialog>;
}

export function ApprovalRequestDialog({ account, operation, onClose }) {
  const api = useManagementApi();
  const navigate = useNavigate();
  const [id] = useState(() => crypto.randomUUID());
  return <ApprovalDialog title={'Request: '+approvalOperations[operation]}
    description={account.name + ' requires an independent Super Admin decision within 24 hours.'}
    reasons={operation === 'reset' ? resetReasons : lifecycleReasons} onClose={onClose} onSubmit={async fields => {
      const result = await api(apiRoot,{method:'POST',data:{
        id,operation,target:account.id,version:account.version,reason:fields.get('reason'),password:fields.get('password'),
      }});
      navigate(root+'/approvals/'+result.id);
    }} />;
}

function ApprovalDetail({ id, capability, actor }) {
  const api = useManagementApi();
  const [revision,setRevision] = useState(0);
  const [decision,setDecision] = useState(null);
  const request = useManagementResource(api,apiRoot+'/'+id,undefined,revision);
  const record = request.data;
  const allowed = record ? availableApprovalDecisions(record,capability,actor) : [];
  return <ResourceState {...request} retry={() => setRevision(value=>value+1)}>
    {record && <div className="space-y-3">
      <Link className="text-adm-lime underline" to={root+'/approvals'}>Back to approvals</Link>
      <h3 className="font-semibold">{approvalOperations[record.operation]}</h3>
      <p className="text-sm">{record.targetName ?? record.targetId} · <span className="capitalize">{record.state}</span></p>
      <dl className="grid gap-2 text-sm sm:grid-cols-2">
        {[
          ['Reason',record.reason],['Created',dates.format(new Date(record.createdAt))],
          ['Expires',dates.format(new Date(record.expiresAt))],['Requester ID',record.requesterId],
          ['Request ID',record.id],['Decision actor',record.decidedBy],
          ['Target record at request',dates.format(new Date(record.targetVersion))],
          ['Decision time',record.decidedAt ? dates.format(new Date(record.decidedAt)) : null],
          ['Sessions revoked',record.revokedCount],['Delivery',delivery[record.delivery]],
        ].filter(([,value]) => value != null).map(([label,value]) => <div key={label} className="min-w-0">
          <dt className="text-adm-muted">{label}</dt><dd className="wrap-anywhere">{value}</dd>
        </div>)}
      </dl>
      {record.state === 'pending' && record.eligibleApprovers < 2 && <p role="status">Two eligible Super Admins outside the target account are required.</p>}
      {record.state === 'pending' && record.operation === 'reset' && !capability.reset && <p role="status">Verified reset delivery is unavailable.</p>}
      {record.state === 'invalidated' && <p role="status">The target or requester changed. Review the account before making a new request.</p>}
      <div className="flex flex-wrap gap-2">{allowed.map(item => <button key={item} className={action} onClick={() => setDecision(item)}>{decisions[item]}</button>)}</div>
      {decision && allowed.includes(decision) && <ApprovalDialog title={decisions[decision]}
        description={approvalOperations[record.operation] + ' for ' + (record.targetName ?? record.targetId) + '.'}
        onClose={() => setDecision(null)} onSubmit={async fields => {
          await api(apiRoot+'/'+id+'/'+decision,{method:'POST',data:{password:fields.get('password')}});
          setDecision(null);
          setRevision(value=>value+1);
        }} />}
    </div>}
  </ResourceState>;
}

function ApprovalDirectory() {
  const api = useManagementApi();
  const [page,setPage] = useState(1);
  const [revision,setRevision] = useState(0);
  const results = useManagementResource(api,apiRoot,{page},revision);
  return <ResourceState {...results} retry={() => setRevision(value=>value+1)}>
    {results.data?.items.length ? <ul className="divide-y divide-adm-line">
      {results.data.items.map(record => <li className="flex flex-wrap justify-between gap-2 py-3 text-sm" key={record.id}>
        <Link className="text-adm-lime underline" to={root+'/approvals/'+record.id}>
          {approvalOperations[record.operation]} · {record.targetName ?? record.targetId}
        </Link>
        <span className="capitalize">{record.state}</span>
      </li>)}
    </ul> : <p className="text-sm">No approval requests.</p>}
    <nav className="flex items-center gap-2" aria-label="Approval pages">
      <button className={action} disabled={page===1} onClick={() => setPage(page-1)}>Previous</button>
      <span className="text-sm">Page {page}</span>
      <button className={action} disabled={!results.data?.hasNext} onClick={() => setPage(page+1)}>Next</button>
    </nav>
  </ResourceState>;
}

export default function AdministratorApprovals({ id, capability, actor }) {
  if (!capability?.approvals) return <p role="status">Administrator approvals are unavailable.</p>;
  return <section aria-label="Administrative Approvals" className="space-y-3 rounded-xl bg-adm-card p-4">
    <h2 className="text-xl font-bold">Administrative Approvals</h2>
    {id ? <ApprovalDetail key={id} id={id} capability={capability} actor={actor} /> : <ApprovalDirectory />}
  </section>;
}
