import { useEffect, useRef, useState } from 'react';
import { useAdminSession } from '../../../auth/adminSessionContext.js';
import { hasAdminPermission } from '../../../auth/adminPermissions.js';
import { changePodMaintenance, monitoringResources, readMonitoringResource } from '../viewmodels/adminMonitoring.js';

const button = 'min-h-11 rounded-lg border border-adm-line px-3 text-sm font-semibold hover:bg-adm-chip focus-visible:outline-2 focus-visible:outline-adm-lime disabled:opacity-50';

function formatValue(value, field) {
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  if (value == null) return 'Unavailable';
  if (['start_time', 'end_time'].includes(field) && Number.isFinite(Date.parse(value))) {
    return new Intl.DateTimeFormat('en-GB', {
      dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Colombo',
    }).format(new Date(value));
  }
  return String(value);
}

function MonitoringCard({ resource, session, user, workspace }) {
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState(null);
  const [action, setAction] = useState(null);
  const pendingAction = useRef(null);
  const retry = () => setAttempt(previous => previous + 1);
  const rows = result?.attempt === attempt ? result.rows : null;
  const failed = result?.attempt === attempt && result.failed;
  const canMaintain = resource.key === 'pods' && hasAdminPermission(user, 'pods.maintenance');

  useEffect(() => {
    const controller = new AbortController();
    readMonitoringResource(session.request, user, workspace, resource.key, controller.signal)
      .then(data => { if (!controller.signal.aborted) setResult({ attempt, rows: data }); })
      .catch(() => { if (!controller.signal.aborted) setResult({ attempt, failed: true }); });
    return () => controller.abort();
  }, [attempt, resource.key, session, user, workspace]);

  useEffect(() => () => pendingAction.current?.abort(), []);

  async function maintain(pod) {
    if (pendingAction.current) return;
    const controller = new AbortController();
    pendingAction.current = controller;
    setAction({ busy: true });
    try {
      await changePodMaintenance(session.request, user, pod, controller.signal);
      if (!controller.signal.aborted) {
        retry();
        setAction({ message: 'Pod status updated.' });
      }
    } catch {
      if (!controller.signal.aborted) {
        retry();
        setAction({ message: 'Could not change pod status. Check the latest status before retrying.', failed: true });
      }
    } finally {
      pendingAction.current = null;
    }
  }

  const fields = Object.entries(resource.fields);
  return (
    <section className="min-w-0 rounded-xl border border-adm-line bg-adm-card p-4" aria-labelledby={'monitor-' + resource.key}>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 id={'monitor-' + resource.key} className="font-semibold">{resource.title}</h2>
        <button type="button" className={button} aria-label={'Refresh ' + resource.title} disabled={action?.busy} onClick={retry}>Refresh</button>
      </div>
      {action?.message && <p role={action.failed ? 'alert' : 'status'} className="mb-3 text-sm">{action.message}</p>}
      {failed ? <p role="alert" className="text-sm text-adm-muted">Data temporarily unavailable.</p>
        : !rows ? <p role="status" className="text-sm text-adm-muted">Loading data...</p>
        : !rows.length ? <p className="text-sm text-adm-muted">No records returned.</p>
        : <div className="max-h-80 overflow-auto focus-visible:outline-2 focus-visible:outline-adm-lime"
            tabIndex={0} role="region" aria-label={resource.title + ' data'}>
            <table className="w-full text-left text-sm">
              <thead><tr>
                {fields.map(([key, label]) => <th key={key} scope="col" className="px-2 py-2 text-adm-muted">{label}</th>)}
                {canMaintain && <th scope="col" className="px-2 py-2 text-adm-muted">Maintenance</th>}
              </tr></thead>
              <tbody>{rows.map((row, index) => (
                <tr key={row.id ?? index} className="border-t border-adm-line">
                  {fields.map(([key]) => <td key={key} className="px-2 py-2">{formatValue(row[key], key)}</td>)}
                  {canMaintain && <td className="px-2 py-2">
                    {['AVAILABLE', 'MAINTENANCE'].includes(row.status) && (
                      <button type="button" className={button} disabled={action?.busy}
                        aria-label={(row.status === 'AVAILABLE' ? 'Place in maintenance: ' : 'Reopen pod: ') + row.id}
                        onClick={() => maintain(row)}>
                        {row.status === 'AVAILABLE' ? 'Place in maintenance' : 'Reopen'}
                      </button>
                    )}
                  </td>}
                </tr>
              ))}</tbody>
            </table>
          </div>}
    </section>
  );
}

export default function OperationsDashboard({ workspace }) {
  const { session, snapshot: { user } } = useAdminSession();
  const resources = monitoringResources(user, workspace);
  return (
    <div className="space-y-4">
      <h2 className="text-xl font-bold">{workspace === 'gym' ? 'Gym operations' : 'Caf\u00e9 operations'}</h2>
      {workspace === 'gym' && <p className="text-sm text-adm-muted">Booking times are shown in Sri Lanka time.</p>}
      {resources.length ? <div className="grid gap-4 lg:grid-cols-2">
        {resources.map(resource => <MonitoringCard key={workspace + ':' + resource.key}
          resource={resource} user={user} session={session} workspace={workspace} />)}
      </div> : <p className="text-sm text-adm-muted">This account has no monitoring permissions for this workspace.</p>}
    </div>
  );
}
