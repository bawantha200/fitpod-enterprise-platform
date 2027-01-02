import { paymentLabel } from '../../../../../shared/models/paymentStatus.js';
import { CafeRefundDetail } from '../../../cafe-storefront/views/pages/CafeCancellation';
import AddMoney from './AddMoney';
import { validOrder } from '../../models/topup';
import { filterActivity, HISTORY_LIMIT } from '../../models/activity';
import { Link, useOutletContext, useSearchParams } from 'react-router-dom';
import { validId } from '../../../bookings/models/booking';
import WalletMobile from './WalletMobile';
import { useMemo, useState } from 'react';
import {
  ArrowDownLeft, ArrowUpRight, ChevronDown, CheckCircle2, Clock3, CreditCard,
  LoaderCircle, RefreshCw, Search, Wallet, X,
} from 'lucide-react';
import useWalletViewModel from '../../viewmodels/useWalletViewModel';

import TopupDetails from '../TopupDetails';

const PAGE_SIZE = 10;

const noticeStyles = {
  success: 'border-[#B6FF00]/20 bg-[#B6FF00]/[0.08] text-[#D8FFA0]',
  pending: 'border-blue-400/20 bg-blue-400/[0.08] text-blue-100',
  info: 'border-white/10 bg-white/[0.04] text-white/80',
  error: 'border-red-400/20 bg-red-400/[0.08] text-red-100',
};

const WalletPage = () => {
  const [params] = useSearchParams();
  const cafe = params.get('activity') === 'cafe';
  const [showHistory, setShowHistory] = useState(cafe);
  const [method, setMethod] = useState('all');
  const {
    balance, details, transactions, historyFailed, financialUnavailable, amountText, custom, isLoading, isSubmitting,
    pending, checkAgain, retryAttempt, notice, receipt, isReviewing, setIsReviewing, formatPrice, loadWallet,
    selectPreset, handleAmountChange, startPayHereCheckout, openPaymentReview,
  } = useWalletViewModel(showHistory);
  const [search, setSearch] = useState(cafe && validId(params.get('order')) ? params.get('order') : '');
  const [typeFilter, setTypeFilter] = useState(cafe ? 'cafe' : 'all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [requestedPage, setPage] = useState(1);
  const [expandedId, setExpandedId] = useState(null);


  const filteredTransactions = useMemo(() => filterActivity(transactions, {
    search, method, type: typeFilter, status: statusFilter, from: fromDate, to: toDate,
  }), [transactions, search, method, typeFilter, statusFilter, fromDate, toDate]);
  const pageCount = Math.max(1, Math.ceil(filteredTransactions.length / PAGE_SIZE));
  const page = Math.min(requestedPage, pageCount);
  const pageItems = showHistory
    ? filteredTransactions.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE)
    : transactions.slice(0, 5);
  const rangeInvalid = fromDate && toDate && fromDate > toDate;
  const reset = () => {
    setSearch('');
    setMethod('all'); setTypeFilter('all');
    setStatusFilter('all');
    setFromDate('');
    setToDate('');
    setPage(1);
  };

  const formatDate = (value) => value ? new Date(value).toLocaleString('en-LK', { dateStyle: 'medium', timeStyle: 'short', timeZone:'Asia/Colombo' }) : 'Date unavailable';

  const { mobile, name } = useOutletContext();

  const bookingId = params.get('bookingId');
  const blocked = Boolean(details?.status === 'INACTIVE' || financialUnavailable || pending || isSubmitting);
  const messages = <>
    {details?.status === 'INACTIVE' && <p role="status" className="mb-4 text-amber-200">Wallet inactive. New top-ups and Wallet payments are unavailable. You can still view your history.</p>}
    {financialUnavailable && <p role="status" className="mb-4 text-sm text-amber-200">Wallet and payment operations are temporarily unavailable. Keep any pending order reference and check again later.</p>}
          {params.get("checkout") === "cafe" && <Link className="my-3 block font-bold text-[#B6FF00]" to="/cafe-order/pay">Return to Cafe checkout</Link>}
          {details?.id && <details className="mb-4 rounded-2xl border border-white/10 p-4 text-sm break-all">
            <summary className="cursor-pointer text-[#B6FF00]">Wallet details</summary>
            <p>Wallet ID: {details.id}</p><p>Currency: LKR</p>
            {details.status && <p>Status: {paymentLabel(details.status)}</p>}
            {details.updatedAt && <p>Updated: {formatDate(details.updatedAt)} (Colombo)</p>}
          </details>}
          {validId(bookingId) && <div className="my-4 rounded-2xl border border-white/10 bg-[#151515] p-4 text-sm">
            <p className="text-white/70">Your hold may expire during checkout. Return to check the reservation and confirm payment separately.</p>
            <Link className="mt-3 inline-block font-bold text-[#B6FF00]" to={'/customer/bookings/' + bookingId + '/payment'}>
              Return to booking payment
            </Link>
          </div>}
          {notice && <div role="status" className={`mb-6 flex items-start gap-3 rounded-2xl border px-4 py-3.5 text-sm ${noticeStyles[notice.type] || noticeStyles.info}`}>
            {notice.type === 'success' ? <CheckCircle2 size={18} className="mt-0.5 shrink-0" /> : <Clock3 size={18} className="mt-0.5 shrink-0" />}
            <div className="min-w-0">
              <p>{notice.text}</p>
              <TopupDetails orderId={notice.orderId || (validOrder(pending) ? pending : null)} />
              {!financialUnavailable && validOrder(pending) && <p className="mt-2 break-all text-xs">Order {pending}</p>}
              {pending && notice.type === 'info' && <div className="mt-3 flex flex-wrap gap-4 font-bold">
                <button className="underline" onClick={checkAgain}>Check status again</button>
                <button className="underline" onClick={loadWallet}>Refresh Wallet</button>
                {notice.retry && details?.status !== 'INACTIVE' && <button className="underline" onClick={retryAttempt}>Retry same top-up (Rs. {notice.retry.amount})</button>}
              </div>}
            </div>
          </div>}
          {!isLoading && balance === null && <p role="alert" className="mb-4 text-sm text-amber-200">
            Balance unavailable. <button className="underline" onClick={loadWallet}>Retry</button>
          </p>}
          {receipt && <section aria-label="Top-up receipt" className="mb-6 rounded-2xl border border-[#B6FF00]/20 bg-[#B6FF00]/[0.06] p-5 sm:p-6">
            <div className="flex items-center gap-3"><CheckCircle2 className="text-[#B6FF00]" /><div><h2 className="font-bold">Wallet topped up</h2><p className="text-xs text-white/50">PayHere payment confirmed</p></div></div>
            <div className="mt-5 grid gap-3 text-sm sm:grid-cols-3"><p><span className="block text-xs text-white/45">Amount added</span><strong className="mt-1 block text-[#B6FF00]">{formatPrice(receipt.amount)}</strong></p><p><span className="block text-xs text-white/45">Balance at verification</span><strong className="mt-1 block">{formatPrice(receipt.newBalance)}</strong></p><p className="min-w-0"><span className="block text-xs text-white/45">Receipt reference</span><strong className="mt-1 block truncate">{receipt.orderId}</strong></p></div>
            <TopupDetails orderId={receipt.orderId} />
          </section>}
  </>;
  const topup = financialUnavailable ? null : <AddMoney {...{ mobile, amountText, custom, formatPrice, selectPreset, handleAmountChange,
    openPaymentReview, disabled: blocked || isLoading }} />;
  const history = (
          <section className="mt-6 overflow-hidden rounded-[28px] border border-white/[0.09] bg-[#101210]">
            <div className="flex flex-col gap-3 border-b border-white/[0.07] px-5 py-5 sm:px-7">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="text-lg font-bold">{showHistory ? 'Transaction history' : 'Recent transactions'}</h2>
                <button type="button" className="min-h-10 text-sm font-semibold text-[#B6FF00]"
                  onClick={() => setShowHistory(!showHistory)}>{showHistory ? 'View recent' : 'Transaction history'}</button>
              </div>
              <div className="flex flex-wrap gap-x-5 gap-y-2 text-sm font-semibold text-[#B6FF00]">
                <Link to="/wallet/history">
                  Booking payment history
                </Link>
                <Link to="/wallet/history?view=topups">
                  Top-up history
                </Link>
              </div>
              {showHistory && <>
              <p className="text-xs leading-5 text-white/65">Activity is paged in batches of {HISTORY_LIMIT}. Times shown in Colombo. Card attempts are not Wallet entries.</p>
              <div className="grid min-w-0 gap-2 sm:grid-cols-2 xl:grid-cols-5">
                <label className="relative min-w-0 sm:col-span-2 lg:col-span-1"><Search size={15} className="absolute left-3 top-3 text-white/35" /><input value={search} onChange={(event) => { setSearch(event.target.value); setPage(1); }} placeholder="Search activity" aria-label="Search transactions" className="h-10 w-full rounded-lg border border-white/10 bg-black/30 pl-9 pr-3 text-xs outline-none focus:border-[#B6FF00]/60" /></label>
                <select value={typeFilter} onChange={(event) => { setTypeFilter(event.target.value); setPage(1); }} aria-label="Filter by transaction type" className="h-10 min-w-0 rounded-lg border border-white/10 bg-[#151515] px-3 text-xs text-white/75"><option value="all">All activity</option><option value="topup">Top-ups</option><option value="booking">Booking payments</option><option value="cafe">Café payments</option><option value="credit">Credits</option><option value="debit">Wallet debits</option><option value="card">Card payments</option><option value="refund">Refunds</option></select>
                <select aria-label="Payment method" className="h-10 min-w-0 rounded-lg bg-[#151515] px-3 text-xs" value={method} onChange={event => { setMethod(event.target.value); setPage(1); }}>
                  <option value="all">All methods</option><option value="WALLET">Wallet</option><option value="PAYHERE">PayHere</option>
                </select>
                <select value={statusFilter} onChange={(event) => { setStatusFilter(event.target.value); setPage(1); }} aria-label="Filter by status" className="h-10 min-w-0 rounded-lg border border-white/10 bg-[#151515] px-3 text-xs text-white/75"><option value="all">All statuses</option><option value="success">Successful</option><option value="pending">Pending</option><option value="failed">Failed</option><option value="cancelled">Cancelled</option><option value="expired">Expired</option><option value="refunded">Refund credited</option></select>
                <input aria-label="From date" type="date" value={fromDate} onChange={(event) => { setFromDate(event.target.value); setPage(1); }} className="h-10 min-w-0 rounded-lg border border-white/10 bg-[#151515] px-3 text-xs text-white/75" />
                <input aria-label="To date" type="date" value={toDate} onChange={(event) => { setToDate(event.target.value); setPage(1); }} className="h-10 min-w-0 rounded-lg border border-white/10 bg-[#151515] px-3 text-xs text-white/75" />
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-white/70">
                <span role="status">{rangeInvalid ? 'Choose an end date on or after the start date.' :
                  !historyFailed && !isLoading && filteredTransactions.length + ' matches'}</span>
                <button className="min-h-9 underline" onClick={reset}>Clear filters</button>
              </div>
              </>}
            </div>
            {isLoading ? <div className="space-y-3 p-5 sm:p-7" aria-label="Loading transactions">{[0, 1, 2].map((item) => <div key={item} className="h-16 animate-pulse rounded-xl bg-white/[0.04]" />)}</div>
              : historyFailed ? <p role="alert" className="p-5 text-sm text-white/70">Transaction history unavailable. <button onClick={loadWallet} className="underline">Retry</button></p>
              : pageItems.length === 0 ? <div className="px-5 py-12 text-center sm:px-7"><div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-white/[0.04] text-white/40"><Wallet size={21} /></div><h3 className="mt-4 text-sm font-bold text-white/80">{transactions.length ? 'No matching transactions' : 'No transactions yet'}</h3><p className="mt-1 text-xs text-white/40">{transactions.length ? 'Change the filters or search terms.' : 'Your top-ups and wallet activity will appear here.'}</p></div>
              : <div className="divide-y divide-white/[0.06]">{pageItems.map((transaction) => {
                const credit = transaction.type === 'credit';
                const card = ['card','attempt'].includes(transaction.type);
                const Icon = card ? CreditCard : credit ? ArrowDownLeft : ArrowUpRight;
                const expanded = expandedId === transaction.id;
                const kind = transaction.type === 'attempt' ? 'Wallet attempt' : card ? (transaction.kind === 'topup' ? 'Top-up attempt' : 'Card payment') : transaction.refund ? 'Refund credit' : credit ? 'Wallet credit' : 'Wallet debit';
                const sign = card || transaction.amount === null ? '' : credit ? '+ ' : '- ';
                return <article key={transaction.id} className={mobile ? "px-3 py-4 [overflow-wrap:anywhere]" : "px-7 py-4 [overflow-wrap:anywhere]"}>
                  <button type="button" aria-expanded={expanded} onClick={() => setExpandedId(expanded ? null : transaction.id)}
                    className="grid w-full grid-cols-[auto_minmax(0,1fr)_minmax(0,38%)] items-center gap-2 text-left sm:gap-4">
                    <span className={credit ? 'rounded-full bg-[#B6FF00]/10 p-2 text-[#B6FF00]' : 'rounded-full bg-white/10 p-2'}><Icon size={18} /></span>
                    <span className="min-w-0">
                      <strong className="block text-sm">{transaction.title}</strong>
                      <span className="mt-1 block text-xs text-white/60">{formatDate(transaction.createdAt)}</span>
                      {card && <span className="text-xs text-white/70">No Wallet deduction</span>}
                    </span>
                    <span className="text-right">
                      <strong className={credit ? 'text-sm tabular-nums text-[#B6FF00]' : 'text-sm tabular-nums'}>{sign}{formatPrice(transaction.amount)}</strong>
                      <span className="mt-1 flex items-center justify-end gap-1 text-xs capitalize text-white/70">
                        {paymentLabel(transaction.status)}<ChevronDown size={14} className={expanded ? 'rotate-180' : ''} />
                      </span>
                    </span>
                  </button>
                  {expanded && <dl className="mt-3 grid gap-3 rounded-xl bg-white/[0.04] p-4 text-xs sm:grid-cols-2">
                    {[
                      ['Type', kind], ['Status', paymentLabel(transaction.status)],
                      ['Reference', transaction.refund ? transaction.id : transaction.referenceId || transaction.id],
                      ['Transaction', transaction.id], ['Payment reference', transaction.paymentReference || transaction.referenceId],
                      ['Method', transaction.method], ['Booking', transaction.bookingId || (transaction.refund && !transaction.cafeOrderId && transaction.referenceId)],
                      ['Café order', transaction.cafeOrderId],
                      ['Balance after transaction', transaction.balanceAfter != null && formatPrice(transaction.balanceAfter)],
                    ].map(([label, value]) => value && <div key={label}>
                      <dt className="text-white/60">{label}</dt><dd className="mt-1 font-semibold">{value}</dd>
                    </div>)}
                  </dl>}
                  {expanded && (transaction.kind === 'topup' || (credit && /^W[BT]-/.test(transaction.referenceId))) &&
                    <TopupDetails orderId={transaction.referenceId}/>}
                  {expanded && transaction.cafeOrderId && transaction.method === 'PAYHERE' && <CafeRefundDetail transaction={transaction} />}
                </article>;
              })}</div>}
            {showHistory && !isLoading && filteredTransactions.length > PAGE_SIZE && <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.07] px-5 py-4 text-xs sm:px-7"><span className="text-white/40">Page {page} of {pageCount}</span><div className="flex gap-2"><button type="button" disabled={page <= 1} onClick={() => setPage(page - 1)} className="rounded-lg border border-white/10 px-3 py-2 disabled:opacity-40">Previous</button><button type="button" disabled={page >= pageCount} onClick={() => setPage(page + 1)} className="rounded-lg border border-white/10 px-3 py-2 disabled:opacity-40">Next</button></div></div>}
          </section>
  );
  return (
    <div className="portal-wallet">
      <main>
        <div className="mx-auto max-w-[1180px]">
          {mobile ? <WalletMobile {...{ name, balance, formatPrice, isLoading, messages, blocked,
            topup, history, isReviewing, loadWallet }} /> : <>
          <header className="mb-8 flex flex-col gap-5 sm:mb-10 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <div className="mb-3 inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/[0.035] px-3 py-1.5 text-[10px] font-bold uppercase tracking-[0.2em] text-white/50"><Wallet size={13} className="text-[#B6FF00]" /> Customer wallet</div>
              <h1 className="text-3xl font-extrabold tracking-[-0.04em] sm:text-4xl">Your wallet<span className="text-[#B6FF00]">.</span></h1>
              <p className="mt-2 text-sm text-white/55 sm:text-base">Manage your FitPod balance and payment activity.</p>
            </div>
            <button type="button" onClick={loadWallet} disabled={isLoading} className="inline-flex min-h-11 items-center justify-center gap-2 self-start rounded-xl border border-white/10 bg-white/[0.035] px-4 text-sm font-semibold text-white/75 transition hover:border-[#B6FF00]/30 hover:text-white disabled:cursor-wait disabled:opacity-50 sm:self-auto">
              <RefreshCw size={15} className={isLoading ? 'animate-spin' : ''} /> Refresh wallet
            </button>
          </header>
          {messages}
          <div className="grid gap-5 lg:grid-cols-[1.1fr_0.9fr] lg:gap-6">
            <section className="relative min-h-[250px] overflow-hidden rounded-[28px] bg-[#B6FF00] p-6 text-black shadow-[0_18px_60px_rgba(182,255,0,0.08)] sm:p-8">
              <div className="pointer-events-none absolute -right-14 -top-20 h-64 w-64 rounded-full border border-black/[0.08]" />
              <div className="relative flex h-full flex-col justify-between gap-10">
                <div className="flex items-center justify-between gap-4"><div><p className="text-[11px] font-extrabold uppercase tracking-[0.2em] text-black/55">Available balance</p><p className="mt-2 text-sm font-semibold text-black/65">LKR · FitPod wallet</p></div><div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-black/[0.08]"><Wallet size={23} strokeWidth={1.8} /></div></div>
                <div><p className="text-xs font-bold text-black/50">WALLET TOTAL</p>
                  {isLoading ? <div className="mt-2 h-[clamp(2rem,6vw,3.5rem)] w-48 max-w-full animate-pulse rounded-lg bg-black/10" aria-label="Loading wallet balance" /> : <p className="mt-2 break-words text-[clamp(2rem,6vw,3.5rem)] font-black leading-none tracking-[-0.055em]">{balance === null ? 'Unavailable' : formatPrice(balance)}</p>}
                  <p className="mt-4 text-xs font-medium text-black/55">Your wallet is credited after PayHere confirms a payment.</p>
                </div>
              </div>
            </section>

            {topup}
          </div>
          {history}
          <p className="mx-auto mt-5 max-w-2xl text-center text-[11px] leading-5 text-white/30">Wallet balance updates only after the payment notification is verified by FitPod.</p>
          </>}
        </div>
      </main>

      {!financialUnavailable && isReviewing && <div className="fixed inset-0 z-[60] flex items-end justify-center bg-black/75 p-0 backdrop-blur-sm sm:items-center sm:p-5" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !isSubmitting) setIsReviewing(false); }}>
        <section role="dialog" aria-modal="true" aria-labelledby="wallet-payment-review-title" className="w-full max-w-lg pb-[max(1.5rem,env(safe-area-inset-bottom))] rounded-t-[28px] border border-white/10 bg-[#111111] p-5 shadow-2xl sm:rounded-[28px] sm:p-7">
          <div className="flex items-start justify-between"><div><p className="text-xs font-bold uppercase tracking-[0.18em] text-[#B6FF00]">Review payment</p><h2 id="wallet-payment-review-title" className="mt-2 text-2xl font-extrabold">Add to your wallet</h2></div><button type="button" disabled={isSubmitting} onClick={() => setIsReviewing(false)} aria-label="Close review" className="rounded-full bg-white/[0.06] p-2 text-white/70 disabled:opacity-40"><X size={18} /></button></div>
          <p className="mt-2 text-sm text-white/50">One last look before you top up.</p>
          <div className="mt-6 rounded-2xl bg-[#B6FF00] p-5 text-black"><p className="text-xs font-bold tracking-widest text-black/55">ADDING TO YOUR WALLET</p><p className="mt-3 text-[clamp(1.3rem,6vw,1.875rem)] font-black">{formatPrice(Number(amountText))}</p><p className="mt-1 text-xs text-black/55">LKR · FitPod wallet</p></div>
          <div className="mt-4 rounded-2xl border border-white/10 bg-white/[0.025] p-5"><div className="flex justify-between text-sm"><span className="text-white/50">Payment method</span><strong>PayHere</strong></div><div className="my-4 h-px bg-white/10"/><div className="flex justify-between text-sm font-bold"><span>Total to pay</span><span className="text-[#B6FF00]">{formatPrice(Number(amountText))}</span></div></div>
          <p className="mt-4 text-center text-xs text-white/40">Your wallet is credited after payment is confirmed.</p>
          <button type="button" disabled={blocked || isLoading} onClick={startPayHereCheckout} className="mt-5 flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#B6FF00] px-5 py-3 text-sm font-extrabold text-black disabled:opacity-50">{isSubmitting ? <LoaderCircle size={18} className="animate-spin" /> : <CreditCard size={18} />}{isSubmitting ? 'Connecting to PayHere…' : 'Confirm payment'}</button>
          <p className="mt-3 text-center text-[11px] text-white/40">Secure checkout · Processed by PayHere</p>
        </section>
      </div>}
    </div>
  );
};

export default WalletPage;
