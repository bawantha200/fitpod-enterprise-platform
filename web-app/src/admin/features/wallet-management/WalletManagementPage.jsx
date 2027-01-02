import { useMemo, useRef, useState } from 'react';
import { ChevronRight, Search } from 'lucide-react';
import { useAdminSession } from '../../auth/adminSessionContext';
import { hasAdminPermission } from '../../auth/adminPermissions';
import Dialog from '../../../shared/components/Dialog';
import useBookingResource from '../booking-management/viewmodels/useBookingResource';
import { canReadWallets, money, walletApi } from './walletApi';

const button = 'rounded-lg border border-adm-line bg-adm-chip px-4 py-2 text-sm font-semibold hover:border-adm-lime disabled:opacity-40';
const panel = 'rounded-xl border border-adm-line bg-adm-chip p-4 sm:p-5';
const dates = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Colombo', dateStyle: 'medium', timeStyle: 'short' });
const date = value => value && Number.isFinite(Date.parse(value)) ? dates.format(new Date(value)) : 'Unavailable';
const categories = { booking: 'Booking payment', cafe: 'Café payment', refund: 'Refund credit',
  credit: 'Credit', deduction: 'Deduction', topup: 'Wallet top-up' };

function Resource({ resource, children }) {
  if (resource.status === 'error') return <div role="alert" className={panel}>
    {resource.error?.status === 404 ? 'Wallet not found.' : 'Wallet information unavailable.'}
    <button className={button + ' ml-3'} onClick={resource.retry}>Retry</button>
  </div>;
  if (resource.status !== 'ready') return <p role="status">Loading wallet information…</p>;
  return children(resource.data);
}

function Pages({ stack, change, next }) {
  return <nav aria-label="Results" className="flex flex-wrap items-center justify-between gap-2">
    <button className={button} disabled={!stack.length} onClick={() => change(stack.slice(0, -1))}>Previous</button>
    <span className="text-sm text-adm-muted">Page {stack.length + 1}</span>
    <button className={button} disabled={!next} onClick={() => change([...stack, next])}>Next</button>
  </nav>;
}

function Fields({ values }) {
  return <dl className="mt-3 grid gap-3 text-sm sm:grid-cols-2">
    {Object.entries(values).map(([label, value]) => <div key={label} className="min-w-0">
      <dt className="text-xs text-adm-muted">{label}</dt>
      <dd className="break-all">{value ?? 'Unavailable'}</dd>
    </div>)}
  </dl>;
}

function History({ api, id }) {
  const [stack, change] = useState([]);
  const history = useBookingResource(api.history, { id, cursor: stack.at(-1) });
  return <Resource resource={history}>{({ items, nextCursor }) => <>
    {!items.length && <p className={panel}>No transactions recorded.</p>}
    {items.map(entry => <details key={entry.id} className={panel}>
      <summary className="cursor-pointer">
        <span className="font-semibold">{categories[entry.kind]}</span>
        <span className="ml-3 inline-block tabular-nums">{money(entry.amount)}</span>
        <span className="block text-xs text-adm-muted">{date(entry.createdAt)}</span>
      </summary>
      <Fields values={{ Transaction: entry.id, Type: entry.type, Reference: entry.referenceId,
        'Payment reference': entry.paymentReference, ...(entry.bookingId && { Booking: entry.bookingId }),
        ...(entry.cafeOrderId && { 'Café order': entry.cafeOrderId }) }} />
    </details>)}
    <Pages stack={stack} change={change} next={nextCursor} />
  </>}</Resource>;
}

function Lifecycle({ wallet, api, refresh }) {
  const { snapshot } = useAdminSession();
  const [reason, choose] = useState(null);
  const [busy, wait] = useState(false);
  const submitting = useRef(false);
  const deactivate = wallet.status === 'ACTIVE';
  const label = deactivate ? 'Deactivate Wallet' : 'Activate Wallet';
  const submit = async event => {
    event.preventDefault();
    if (submitting.current || !reason) return;
    // A second submit can arrive before React commits the disabled button.
    // Refresh unmounts this form and supplies a fresh version.
    submitting.current = true;
    wait(true);
    try {
      const changed = await api.transition(wallet.id, { reason, expectedCount: wallet.version,
        status: deactivate ? 'INACTIVE' : 'ACTIVE', correlation: crypto.randomUUID() });
      refresh(changed ? 'Wallet status updated.' : 'No additional change recorded.');
    } catch (error) {
      refresh(error.status === 409 ? 'Wallet changed. Review the latest status.' : 'Change unverified. Check the refreshed status before retrying.');
    }
  };
  if (!['ACTIVE','INACTIVE'].includes(wallet.status)) return null;
  return <section className={panel}>
    <h2 className="mb-3 font-bold">Status · {wallet.status}</h2>
    {wallet.writable && hasAdminPermission(snapshot.user,'wallets.update') && <>
      <button className={button} onClick={() => choose('')}>{label}</button>
      {reason !== null && <Dialog labelledBy="transition" dismissible={!busy} onDismiss={() => choose(null)}>
        <form className="grid gap-4 bg-adm-chip p-5 text-white" onSubmit={submit}>
          <h2 id="transition" className="font-bold">{label}?</h2>
          <p className="break-all">{wallet.name} · {wallet.id}</p>
          <p>{deactivate ? 'New top-ups and Wallet payments will stop. Existing bookings, refunds, authorized settlements and direct card payments remain available.' : 'New top-ups and Wallet payments will be available again.'}</p>
          <label>Administrative reason
            <select className={button+' block w-full'} required disabled={busy} value={reason} onChange={e => choose(e.target.value)}>
              <option value="">Select reason</option><option value="CUSTOMER_REQUEST">Customer request</option>
              <option value="REVIEW">Account review</option>
            </select>
          </label>
          <button className={button} type="button" disabled={busy} onClick={() => choose(null)}>Cancel</button>
          <button className={button} disabled={busy || !reason}>{busy ? 'Submitting…' : 'Confirm change'}</button>
        </form>
      </Dialog>}
    </>}
    {wallet.events && <details className="mt-4"><summary>Wallet status history (latest 50)</summary>
      {!wallet.events.length && <p>No changes recorded.</p>}
      {wallet.events.map(e => <Fields key={e.correlation} values={{ Wallet:e.wallet, Administrator:e.actor,
        Previous:e.previous, New:e.status, Reason:e.reason, Time:date(e.occurredAt), Correlation:e.correlation }} />)}
    </details>}
  </section>;
}

function Directory({ api }) {
  const [status, filter] = useState('');
  const [notice, notify] = useState('');
  const [draft, edit] = useState('');
  const [search, apply] = useState('');
  const [stack, change] = useState([]);
  const [id, select] = useState(null);
  const list = useBookingResource(api.list, id ? null : { search, status, cursor: stack.at(-1) });
  const detail = useBookingResource(api.details, id ? { id } : null);
  if (id) return <>
    <button className={button + ' self-start'} onClick={() => select(null)}>← Back to wallets</button>
    {notice && <p role="status">{notice}</p>}
    <Resource resource={detail}>{wallet => <>
      <section className={panel}>
        <h2 className="break-words text-xl font-bold">{wallet.name}</h2>
        <p className="break-all text-adm-muted">{wallet.email}</p>
        <p className="mt-4 text-2xl font-bold text-adm-lime">{money(wallet.balance)}</p>
        <Fields values={{ 'Wallet ID': wallet.id, 'Customer ID': wallet.customerId,
          Created: date(wallet.createdAt), Updated: date(wallet.updatedAt) }} />
      </section>
      <Lifecycle api={api} wallet={wallet} refresh={message => { notify(message); detail.retry(); }} />
      <h2 className="font-bold">Transactions ({wallet.transactionCount})</h2>
      <History api={api} id={id} />
    </>}</Resource>
  </>;

  return <>
    <form className="flex flex-wrap gap-2" onSubmit={event => {
      event.preventDefault();
      apply(draft.trim());
      change([]);
    }}>
      <input type="search" value={draft} maxLength={120} onChange={event => edit(event.target.value)}
        aria-label="Search customer wallets" placeholder="Name, email, wallet ID or customer ID"
        className="min-w-0 grow rounded-lg border border-adm-line bg-adm-chip p-3 text-sm focus:border-adm-lime" />
      <button className={button}><Search className="mr-2 inline" size={16} />Search</button>
    </form>
    <Resource resource={list}>{({ items, nextCursor, lifecycle }) => <>
      {lifecycle && <select className={button} aria-label="Wallet status" value={status}
        onChange={e => { filter(e.target.value); change([]); }}>
        <option value="">All statuses</option><option>ACTIVE</option><option>INACTIVE</option>
      </select>}
      {!items.length && <p className={panel}>{search ? 'No matching wallets.' : 'No customer wallets.'}</p>}
      {items.map(wallet => <button key={wallet.id} onClick={() => { notify(''); select(wallet.id); }}
        className={panel + ' grid min-w-0 gap-3 text-left hover:border-adm-lime md:grid-cols-2 xl:grid-cols-3'}>
        <span className="min-w-0 break-all"><strong>{wallet.name}</strong>
          <span className="block text-sm text-adm-muted">{wallet.email}</span></span>
        <span className="min-w-0 break-all text-xs text-adm-muted">Wallet · {wallet.id}
          <span className="mt-1 block">Customer · {wallet.customerId}</span></span>
        <span className="font-semibold text-adm-lime tabular-nums xl:text-right">
          {wallet.status} {money(wallet.balance)} <ChevronRight className="inline" size={16} />
          <span className="block text-xs font-normal text-adm-muted">Updated {date(wallet.updatedAt)}</span>
        </span>
      </button>)}
      <Pages stack={stack} change={change} next={nextCursor} />
    </>}</Resource>
  </>;
}

export default function WalletManagementPage() {
  const { session, snapshot } = useAdminSession();
  const api = useMemo(() => walletApi(session.request), [session]);
  if (!canReadWallets(snapshot.user)) return <p role="alert">Wallet access denied.</p>;
  return <div className="flex min-w-0 flex-col gap-4 text-white">
    <header><h1 className="text-2xl font-bold">Wallet Management</h1>
      <p className="text-sm text-adm-muted">Customer balances and posted transactions · Colombo time</p>
    </header>
    <Directory api={api} />
  </div>;
}
