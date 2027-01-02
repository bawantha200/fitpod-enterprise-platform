import { useMemo, useState } from 'react';
import { ChevronRight, Search } from 'lucide-react';
import { useAdminSession } from '../../auth/adminSessionContext';
import { canOpenAdminPath } from '../../auth/adminPermissions';
import useBookingResource from '../booking-management/viewmodels/useBookingResource';
import { money } from '../wallet-management/walletApi';

const box = 'min-w-0 rounded-xl border border-adm-line bg-adm-chip p-4';
const button = 'rounded-lg border border-adm-line px-4 py-2 text-sm font-semibold hover:border-adm-lime disabled:opacity-40';
const input = 'mt-1 block w-full min-w-0 rounded-lg border border-adm-line bg-neutral-950 p-2 text-sm text-white';
const modules = { TOPUP:'Wallet top-up', BOOKING:'Booking', CAFE_ORDER:'Café order' };
const filters = {
  module: modules,
  method: { PAYHERE:'PayHere', WALLET:'Wallet' },
  status: { PENDING:'Pending', SUCCESS:'Success', FAILED:'Failed', CANCELLED:'Cancelled', EXPIRED:'Expired' },
};
const dates = new Intl.DateTimeFormat('en-GB',{ timeZone:'Asia/Colombo',dateStyle:'medium',timeStyle:'short' });
const date = value => value && Number.isFinite(Date.parse(value)) ? dates.format(new Date(value)) : 'Unavailable';
function review(row) {
  if (!row.reviewAvailable) return 'Review information unavailable';
  const events = [row.chargeback && 'Chargeback', row.lateSuccess && 'Late success'].filter(Boolean);
  return events.length ? 'Review required · '+events.join(', ') : 'No review event recorded';
}
function refund(row) {
  if (row.bookingCardRefund) {
    const card = row.bookingCardRefund;
    return [money(card.amount), 'Original payment method', card.status.replaceAll('_', ' '), card.reference,
      card.reviewRequired ? 'Review required' : null]
      .filter(Boolean).join(' / ');
  }
  if (row.cardRefund) return row.cardRefund.replaceAll('_',' ');
  if (row.cafeRefunded) return 'Refunded';
  if (row.bookingRefund != null) return 'Booking refund · '+money(row.bookingRefund);
  return 'Unavailable';
}

function PaymentDetails({ row }) {
  const fields = {
    'Payment ID':row.id, Customer:row.name, Email:row.email, Module:modules[row.module],
    Method:filters.method[row.method], Amount:money(row.amount), 'Stored payment status':row.status,
    'Merchant order':row.orderRef, 'Gateway payment':row.gatewayRef, Created:date(row.createdAt),
    'Paid at':date(row.paidAt), 'Cancelled at':date(row.cancelledAt),
    'Associated reference':row.module === 'TOPUP' ? row.orderRef : row.relatedId,
    'Linked Wallet entries (up to 10)':row.ledger?.join(', ') || null,
    'Review evidence':review(row), 'Last review event':date(row.reviewReceivedAt),
    'Refund evidence':refund(row), 'Refund checked':date(row.refundCheckedAt),
    'Refunded at':date(row.refundedAt),
  };
  return <section className={box} aria-label="Payment details">
    <h2 className="text-lg font-semibold">Payment details</h2>
    <p className="my-3 text-sm text-amber-200">{review(row)}</p>
    <dl className="grid gap-4 text-sm sm:grid-cols-2">{Object.entries(fields).map(([name,value]) =>
      <div key={name} className="min-w-0"><dt className="text-xs text-adm-muted">{name}</dt>
        <dd className="break-all">{value ?? 'Unavailable'}</dd></div>)}</dl>
  </section>;
}

function Directory({ session }) {
  const [query, setQuery] = useState({});
  const [pages, setPages] = useState([]);
  const [id, select] = useState(null);
  const read = useMemo(() => async ({ id, ...params }, signal) => {
    const { data } = await session.request({ path:'/payments'+(id ? '/'+encodeURIComponent(id) : ''), params, signal });
    if (!data?.success || !data.data) throw new Error('Payment records unavailable');
    return data.data;
  }, [session]);
  const resource = useBookingResource(read, id ? { id } : { ...query, cursor:pages.at(-1) });
  const apply = event => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const from = form.get('from'), to = form.get('to');
    if (from && to && from > to) {
      event.currentTarget.elements.to.setCustomValidity('Choose an end date on or after the start date.');
      event.currentTarget.reportValidity();
      return;
    }
    setPages([]);
    setQuery(Object.fromEntries([...form].filter(([,value]) => value)));
    resource.retry();
  };
  const result = resource.data;
  return <div className="flex min-w-0 flex-col gap-4 text-white" data-payment-workspace="">
    <header><h1 className="text-2xl font-bold">Payments &amp; Refunds</h1>
      <p className="text-sm text-adm-muted">Read-only payment records · LKR · Colombo time</p></header>
    <form hidden={!!id} onSubmit={apply} onChange={e => e.currentTarget.elements.to.setCustomValidity('')}
      className={box}>
      <div className="grid min-w-0 gap-3 text-xs text-adm-muted sm:grid-cols-2 xl:grid-cols-3">
        <label className="min-w-0">Customer or reference<input type="search" name="search" maxLength={120}
          placeholder="Name, email or payment reference" className={input}/></label>
        {Object.entries(filters).map(([key,values]) => <label key={key} className="min-w-0 capitalize">{key}
          <select name={key} className={input}><option value="">All</option>
            {Object.entries(values).map(([k,v]) => <option key={k} value={k}>{v}</option>)}</select></label>)}
        <label className="min-w-0">Created from<input type="date" name="from" className={input}/></label>
        <label className="min-w-0">Created through<input type="date" name="to" className={input}/></label>
      </div>
      <div className="mt-4 flex flex-wrap gap-2">
        <button className={button+' flex items-center gap-2 bg-adm-lime text-black'}><Search size={16}/>Search</button>
        <button type="reset" className={button} onClick={e => {
          e.currentTarget.form.elements.to.setCustomValidity('');
          setPages([]); setQuery({}); resource.retry();
        }}>Clear</button>
      </div>
    </form>
    {id && <button className={button+' self-start'} onClick={()=>select(null)}>Back to payments</button>}
    {resource.status==='error' ? <div role="alert" className={box}>Payment information unavailable.{' '}
      <button className={button} onClick={resource.retry}>Retry</button></div>
      : resource.status!=='ready' ? <p role="status">Loading payment records…</p>
      : id ? <PaymentDetails row={result}/> : <>
        {!result.items.length && <p className={box}>No matching payments.</p>}
        {result.items.map(row => <button key={row.id} className={box+' flex items-center gap-3 text-left hover:border-adm-lime'}
          onClick={()=>select(row.id)} data-payment-row="">
          <span className="grid min-w-0 flex-1 gap-2 break-all text-sm md:grid-cols-3">
            <span>{row.name || 'Unavailable'}<small className="block text-adm-muted">{row.orderRef || row.id}</small></span>
            <span>{modules[row.module]} · {filters.method[row.method]}<small className="block text-adm-muted">{date(row.createdAt)}</small></span>
            <span>{money(row.amount)} · {row.status}
              <small className="block text-amber-200">{review(row)}</small>
              {(row.cardRefund || row.cafeRefunded) && <small className="block">{refund(row)}</small>}</span>
          </span><ChevronRight className="shrink-0" size={16}/>
        </button>)}
        <nav aria-label="Payment pages" className="flex flex-wrap items-center justify-between gap-2">
          <button className={button} disabled={!pages.length} onClick={()=>setPages(pages.slice(0,-1))}>Previous</button>
          <span>Page {pages.length+1}</span>
          <button className={button} disabled={!result.nextCursor} onClick={()=>setPages([...pages,result.nextCursor])}>Next</button>
        </nav>
      </>}
  </div>;
}

export default function PaymentManagementPage() {
  const { session, snapshot } = useAdminSession();
  if (snapshot.user?.role !== 'SUPER_ADMIN' || !canOpenAdminPath(snapshot.user,'/admin/payments')) {
    return <p role="alert">Payment access denied.</p>;
  }
  return <Directory key={snapshot.user.id} session={session}/>;
}
