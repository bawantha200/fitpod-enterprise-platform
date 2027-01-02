import { Link } from 'react-router-dom';
import { useAdminSession } from '../../../../auth/adminSessionContext';
import { canReadWallets } from '../../../wallet-management/walletApi';
import Dialog from '../../../../../shared/components/Dialog';
import StatusPill from '../../../../components/StatusPill';
import useUserManagement from '../../viewmodels/useUserManagement';
import { initial, methods, statuses, actions, date, verification } from '../../models/userManagementModel';

const control =
  'rounded-lg border border-adm-line bg-adm-chip px-3 py-2.5 text-sm text-white focus-visible:outline-adm-lime disabled:opacity-50';
const button = control + ' hover:border-adm-lime';
const panel = 'rounded-xl border border-adm-line bg-adm-card p-4';
function Feedback({ resource, retry }) {
  if (resource.error)
    return (
      <div role="alert" className="space-x-3 p-3">
        {resource.error}{' '}
        <button className={button} onClick={retry}>
          Retry
        </button>
      </div>
    );
  if (!resource.data)
    return (
      <p role="status" className="p-3 text-adm-muted">
        Loading…
      </p>
    );
  return null;
}
function CustomerDialog({ model: m }) {
  const { snapshot } = useAdminSession();
  const u = m.detail.data;
  const close = () => m.select(null);
  return (
    <Dialog labelledBy="customer-title" onDismiss={close} dismissible={!m.pending}>
      <div className={panel + ' space-y-4 text-sm text-white'}>
        <div className="flex items-center justify-between gap-3">
          <h2 id="customer-title" className="text-lg font-bold">
            {m.target === 'RESET_PASSWORD' ? 'Send password reset email?' : m.target ? actions[m.target] + ' account?' : 'Customer details'}
          </h2>
          <button className={button} disabled={m.pending} onClick={close} data-dialog-focus>
            Close
          </button>
        </div>
        <Feedback resource={m.detail} retry={m.retry} />
        {u && !m.target && (
          <>
            <dl className="grid grid-cols-[auto_1fr] gap-2">
              {Object.entries({
                'User ID': u.id,
                'Full name': u.name,
                Email: u.email,
                Phone: u.phone,
                'Date of birth': u.birthday,
                Age: u.age,
                Type: u.type,
                Status: statuses[u.status],
                Verification: verification(u.verification),
                'Sign-in': methods[u.method],
                Registered: date(u.registered),
                Updated: date(u.updated),
              }).map(([key, value]) => (
                <div key={key} className="contents">
                  <dt className="text-adm-muted">{key}</dt>
                  <dd className="break-all">{value ?? 'Unavailable'}</dd>
                </div>
              ))}
            </dl>
            {canReadWallets(snapshot?.user) && (
              <Link className="text-adm-lime underline" to="/admin/wallets">
                Search verified customer wallets
              </Link>
            )}
            {u.canManage && u.status !== 'DEACTIVATED' && (
              <div className="flex flex-wrap gap-2">
                {[u.status === 'ACTIVE' ? 'SUSPENDED' : 'ACTIVE', 'DEACTIVATED'].map((status) => (
                  <button key={status} className={button} onClick={() => m.setTarget(status)}>
                    <span className={status === 'DEACTIVATED' ? 'text-adm-red' : 'text-adm-lime'}>
                      {actions[status]} account
                    </span>
                  </button>
                ))}
              </div>
            )}
            {u.canResetPassword && (
              <button className={button} onClick={() => m.setTarget('RESET_PASSWORD')}>Reset password</button>
            )}
          </>
        )}
        {u && m.target && (
          <form onSubmit={m.submit} className="space-y-4">
            <p className="break-words">
              {u.name} · {u.email}
            </p>
            <p role="status">
              {m.target === 'RESET_PASSWORD'
                ? 'Send a single-use, 15-minute reset link to the registered email address above. The current password and sessions remain valid until the customer completes the reset.'
                : m.target === 'ACTIVE'
                ? 'The customer must sign in again.'
                : (m.target === 'DEACTIVATED' ? 'This is permanent in User Management. ' : '') +
                  'Access will stop and sessions will be revoked. Existing bookings and payments stay unchanged.'}
            </p>
            {m.target !== 'ACTIVE' && (
              <label className="block">
                Reason
                <select
                  name="reason"
                  required
                  defaultValue=""
                  disabled={m.pending}
                  className={control + ' mt-2 w-full'}
                >
                  <option value="">Choose a reason</option>
                  {(m.target === 'RESET_PASSWORD' ? ['Credential recovery', 'Suspected exposure'] : u.reasons).map((r) => (
                    <option key={r}>{r}</option>
                  ))}
                </select>
              </label>
            )}
            {m.error && <p role="alert">{m.error}</p>}
            <div className="flex flex-wrap justify-end gap-2">
              <button
                ref={(el) => {
                  if (el) el.focus();
                }}
                type="button"
                className={button}
                disabled={m.pending}
                onClick={close}
              >
                Cancel
              </button>
              <button
                className={
                  'rounded-lg px-4 py-2 font-semibold text-black disabled:opacity-50 ' +
                  (['ACTIVE', 'RESET_PASSWORD'].includes(m.target) ? 'bg-adm-lime' : 'bg-adm-red')
                }
                disabled={m.pending}
              >
                {m.pending ? 'Saving…' : m.target === 'RESET_PASSWORD' ? 'Send reset email' : 'Confirm ' + actions[m.target].toLowerCase()}
              </button>
            </div>
          </form>
        )}
      </div>
    </Dialog>
  );
}
export default function UserManagementPage() {
  const m = useUserManagement();
  const { filters: f, update, stats, list, retry } = m;
  const pages = Math.max(1, Math.ceil((list.data?.total ?? 0) / f.limit));
  return (
    <div className="min-h-full min-w-0 space-y-5 text-white">
      <header>
        <h1 className="text-2xl font-bold">People behind the progress.</h1>
        <p className="text-xs text-adm-muted">
          Customer accounts only · Totals include all non-deleted customers.
        </p>
      </header>
      {m.notice && (
        <p role="status" className="text-adm-lime">
          {m.notice}
        </p>
      )}
      <Feedback resource={stats} retry={retry} />
      {stats.data && (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {['Total', 'Active', 'Suspended', 'Deactivated'].map((label, i) => (
            <div key={label} className={panel}>
              <p className="text-xs text-adm-muted">{label} users</p>
              <strong
                className={
                  'mt-2 block text-2xl ' +
                  ['text-white', 'text-adm-lime', 'text-adm-orange', 'text-adm-red'][i]
                }
              >
                {stats.data[label.toLowerCase()]}
              </strong>
            </div>
          ))}
        </div>
      )}
      <div className="grid grid-cols-2 items-end gap-3 text-xs text-adm-muted md:grid-cols-4">
        <label className="col-span-2">
          Search
          <input
            className={control + ' mt-2 w-full'}
            type="search"
            maxLength={150}
            placeholder="Name, email or user ID"
            value={f.search}
            onChange={(e) => update({ search: e.target.value })}
          />
        </label>
        {Object.entries({
          status: ['Account status', { '': 'All statuses', ...statuses }],
          type: ['User type', { '': 'All permitted', CUSTOMER: 'Customer' }],
          method: ['Authentication', { '': 'All methods', ...methods }],
          sort: ['Sort by', { registered: 'Registration', name: 'Name', email: 'Email', status: 'Status' }],
          direction: ['Order', { desc: 'Descending', asc: 'Ascending' }],
        }).map(([key, [label, options]]) => (
          <label key={key}>
            {label}
            <select
              className={control + ' mt-2 w-full'}
              value={f[key]}
              onChange={(e) => update({ [key]: e.target.value })}
            >
              {Object.entries(options).map(([value, title]) => (
                <option key={value} value={value}>
                  {title}
                </option>
              ))}
            </select>
          </label>
        ))}
        <button className={button} onClick={() => update(initial)}>
          Clear filters
        </button>
      </div>
      <section className={panel + ' min-w-0 text-sm'}>
        <Feedback resource={list} retry={retry} />
        {list.data && (
          <>
            <h2 className="mb-3 font-semibold">Customers · {list.data.total}</h2>
            {!list.data.items.length ? (
              <p>No customers found.</p>
            ) : (
              <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Customer results">
                <table className="w-full text-left">
                  <thead className="hidden text-xs text-adm-muted lg:table-header-group">
                    <tr>
                      {[
                        'Customer',
                        'Type',
                        'Authentication',
                        'Email verification',
                        'Status',
                        'Registered',
                        'Actions',
                      ].map((h) => (
                        <th key={h} className="px-2 py-3">
                          {h}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="block lg:table-row-group">
                    {list.data.items.map((u) => (
                      <tr key={u.id} className="block border-t border-adm-line py-3 lg:table-row">
                        <td className="flex items-center gap-2 py-3 lg:px-2">
                          <span
                            aria-hidden
                            className="grid size-10 shrink-0 place-items-center rounded-full bg-adm-chip font-bold text-adm-lime"
                          >
                            {u.name
                              .trim()
                              .split(/\s+/)
                              .slice(0, 2)
                              .map((n) => n[0])
                              .join('')
                              .toUpperCase()}
                          </span>
                          <div className="break-all">
                            <strong>{u.name}</strong>
                            <p className="text-xs text-adm-muted">{u.email}</p>
                          </div>
                        </td>
                        {Object.entries({
                          Type: 'Customer',
                          Authentication: methods[u.method],
                          Verification: verification(u.verification),
                          Status: (
                            <StatusPill
                              tone={
                                u.status === 'ACTIVE' ? 'green' : u.status === 'SUSPENDED' ? 'amber' : 'red'
                              }
                            >
                              {statuses[u.status]}
                            </StatusPill>
                          ),
                          Registered: date(u.registered),
                        }).map(([label, value]) => (
                          <td
                            key={label}
                            className="flex flex-wrap justify-between gap-1 py-1 lg:table-cell lg:px-2"
                          >
                            <span className="text-adm-muted lg:hidden">{label}</span>
                            {value}
                          </td>
                        ))}
                        <td className="block py-2 lg:table-cell">
                          <button
                            onClick={() => m.select(u.id)}
                            className={button + ' w-full'}
                            aria-label={'View details for ' + u.name}
                          >
                            View details
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
              <button className={button} disabled={f.page === 1} onClick={() => update({ page: f.page - 1 })}>
                Previous
              </button>
              <span>
                Page {f.page} of {pages}
              </span>
              <button
                className={button}
                disabled={f.page >= Math.min(pages, 10000)}
                onClick={() => update({ page: f.page + 1 })}
              >
                Next
              </button>
            </div>
          </>
        )}
      </section>
      {m.id && <CustomerDialog model={m} />}
    </div>
  );
}
