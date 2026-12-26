import { useOutletContext } from 'react-router-dom';
import WalletMobile from './WalletMobile';
import { useMemo, useState } from 'react';
import {
  AlertCircle, ArrowDownLeft, ArrowUpRight, CheckCircle2, Clock3, CreditCard,
  LoaderCircle, Plus, RefreshCw, Search, ShieldCheck, Wallet, X,
} from 'lucide-react';
import useWalletViewModel from '../../viewmodels/useWalletViewModel';

const PAGE_SIZE = 10;
const noticeStyles = {
  success: 'border-[#B6FF00]/20 bg-[#B6FF00]/[0.08] text-[#D8FFA0]',
  pending: 'border-blue-400/20 bg-blue-400/[0.08] text-blue-100',
  info: 'border-white/10 bg-white/[0.04] text-white/80',
  error: 'border-red-400/20 bg-red-400/[0.08] text-red-100',
};

const WalletPage = () => {
  const {
    balance, transactions, amountText, presetAmounts, isLoading, isSubmitting, financialUnavailable,
    error, notice, receipt, isReviewing, setIsReviewing, formatPrice, loadWallet,
    selectPreset, handleAmountChange, startPayHereCheckout, openPaymentReview,
  } = useWalletViewModel();
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [page, setPage] = useState(1);
  const [expandedId, setExpandedId] = useState(null);

  const filteredTransactions = useMemo(() => transactions.filter((transaction) => {
    const query = search.trim().toLowerCase();
    const matchesSearch = !query || `${transaction.title} ${transaction.referenceId || ''}`.toLowerCase().includes(query);
    const matchesType = typeFilter === 'all' || transaction.type === typeFilter;
    const matchesStatus = statusFilter === 'all' || transaction.status === statusFilter;
    const timestamp = transaction.createdAt ? new Date(transaction.createdAt).getTime() : 0;
    const matchesFrom = !fromDate || timestamp >= new Date(`${fromDate}T00:00:00`).getTime();
    const matchesTo = !toDate || timestamp <= new Date(`${toDate}T23:59:59.999`).getTime();
    return matchesSearch && matchesType && matchesStatus && matchesFrom && matchesTo;
  }), [transactions, search, typeFilter, statusFilter, fromDate, toDate]);
  const pageCount = Math.max(1, Math.ceil(filteredTransactions.length / PAGE_SIZE));
  const pageItems = filteredTransactions.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  const formatDate = (value) => value ? new Date(value).toLocaleString('en-LK', { dateStyle: 'medium', timeStyle: 'short' }) : 'Date unavailable';

  const { mobile, name } = useOutletContext();
  const messages = <>
          {notice && <div role="status" className={`mb-6 flex items-start gap-3 rounded-2xl border px-4 py-3.5 text-sm ${noticeStyles[notice.type] || noticeStyles.info}`}>
            {notice.type === 'success' ? <CheckCircle2 size={18} className="mt-0.5 shrink-0" /> : <Clock3 size={18} className="mt-0.5 shrink-0" />}
            <p>{notice.text}</p>
          </div>}
          {error && <div role="alert" className="mb-6 flex items-start gap-3 rounded-2xl border border-red-400/20 bg-red-400/[0.08] px-4 py-3.5 text-sm text-red-100">
            <AlertCircle size={18} className="mt-0.5 shrink-0" /><div className="flex-1">{error}</div>
            <button type="button" onClick={loadWallet} className="shrink-0 font-bold text-white underline underline-offset-4">Retry</button>
          </div>}

          {receipt && <section aria-label="Top-up receipt" className="mb-6 rounded-2xl border border-[#B6FF00]/20 bg-[#B6FF00]/[0.06] p-5 sm:p-6">
            <div className="flex items-center gap-3"><CheckCircle2 className="text-[#B6FF00]" /><div><h2 className="font-bold">Wallet topped up</h2><p className="text-xs text-white/50">PayHere payment confirmed</p></div></div>
            <div className="mt-5 grid gap-3 text-sm sm:grid-cols-3"><p><span className="block text-xs text-white/45">Amount added</span><strong className="mt-1 block text-[#B6FF00]">{formatPrice(receipt.amount)}</strong></p><p><span className="block text-xs text-white/45">New balance</span><strong className="mt-1 block">{formatPrice(receipt.newBalance)}</strong></p><p className="min-w-0"><span className="block text-xs text-white/45">Receipt reference</span><strong className="mt-1 block truncate">{receipt.orderId}</strong></p></div>
          </section>}
  </>;
  const topup = financialUnavailable ? null : (
            <section className="rounded-[28px] border border-white/[0.09] bg-[#101210] p-5 sm:p-7">
              <div className="flex items-start justify-between gap-4">{mobile ? <h2 className="text-[25px] font-extrabold">Add Money</h2> : <div><p className="text-xs font-bold uppercase tracking-[0.18em] text-[#B6FF00]">Add funds</p><h2 className="mt-2 text-xl font-extrabold tracking-tight sm:text-2xl">Top up your wallet</h2></div>}<div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#B6FF00]/10 text-[#B6FF00]"><Plus size={20} /></div></div>
              <p className="mt-3 text-sm text-white/60">Choose an amount or enter a custom top-up.</p>
              <div className="mt-5 grid grid-cols-2 gap-2 sm:grid-cols-3">{presetAmounts.map((amount) => {
                const selected = Number(amountText) === amount;
                return <button key={amount} type="button" onClick={() => selectPreset(amount)} className={`min-h-11 rounded-xl border px-3 text-xs font-bold transition ${selected ? 'border-[#B6FF00]/70 bg-[#B6FF00]/10 text-[#B6FF00]' : 'border-white/[0.08] bg-white/[0.025] text-white/70 hover:border-white/20 hover:text-white'}`}>Rs. {amount.toLocaleString('en-LK')}</button>;
              })}</div>
              <label htmlFor="wallet-topup-amount" className="mb-2 mt-5 block text-xs font-bold text-white/60">Custom amount (LKR)</label>
              <div className="flex min-h-12 items-center rounded-xl border border-white/10 bg-black/30 px-4 focus-within:border-[#B6FF00]/60"><span className="mr-3 text-sm font-bold text-white/40">Rs.</span><input id="wallet-topup-amount" type="text" inputMode="numeric" autoComplete="off" value={amountText} onChange={handleAmountChange} placeholder="Enter amount" className="min-w-0 w-full bg-transparent py-3 text-sm font-bold text-white outline-none placeholder:font-normal placeholder:text-white/25" /><span className="ml-3 text-[10px] font-bold tracking-widest text-white/35">LKR</span></div>
              <p className="mt-2 text-[11px] text-white/35">Minimum Rs. 1 · Maximum Rs. 1,000,000</p>
              <button type="button" onClick={openPaymentReview} disabled={isSubmitting || isLoading || Number(amountText) <= 0} className="mt-5 flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#B6FF00] px-5 py-3 text-sm font-extrabold text-black transition hover:bg-white disabled:cursor-not-allowed disabled:bg-[#B6FF00]/40"><CreditCard size={18} />Continue to review</button>
              <div className="mt-4 flex items-center justify-center gap-2 text-[11px] text-white/40"><ShieldCheck size={14} className="text-[#B6FF00]/80" />Secure checkout · Processed by PayHere</div>
            </section>
  );
  const history = (
          <section className="mt-6 overflow-hidden rounded-[28px] border border-white/[0.09] bg-[#101210]">
            <div className="flex flex-col gap-3 border-b border-white/[0.07] px-5 py-5 sm:px-7"><div className="flex flex-wrap items-center justify-between gap-3"><div><p className="text-xs font-bold uppercase tracking-[0.18em] text-white/40">Wallet activity</p><h2 className="mt-1 text-xl font-extrabold tracking-tight">Transaction history</h2></div><span className="rounded-full border border-white/10 px-3 py-1.5 text-xs font-semibold text-white/45">{transactions.length} latest · up to 100</span></div>
              <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-5">
                <label className="relative sm:col-span-2 lg:col-span-1"><Search size={15} className="absolute left-3 top-3 text-white/35" /><input value={search} onChange={(event) => { setSearch(event.target.value); setPage(1); }} placeholder="Search activity" aria-label="Search transactions" className="h-10 w-full rounded-lg border border-white/10 bg-black/30 pl-9 pr-3 text-xs outline-none focus:border-[#B6FF00]/60" /></label>
                <select value={typeFilter} onChange={(event) => { setTypeFilter(event.target.value); setPage(1); }} aria-label="Filter by transaction type" className="h-10 rounded-lg border border-white/10 bg-[#151515] px-3 text-xs text-white/75"><option value="all">All activity</option><option value="credit">Credits</option><option value="debit">Debits</option></select>
                <select value={statusFilter} onChange={(event) => { setStatusFilter(event.target.value); setPage(1); }} aria-label="Filter by status" className="h-10 rounded-lg border border-white/10 bg-[#151515] px-3 text-xs text-white/75"><option value="all">All statuses</option><option value="success">Successful</option><option value="pending">Pending</option><option value="failed">Failed</option></select>
                <input aria-label="From date" type="date" value={fromDate} onChange={(event) => { setFromDate(event.target.value); setPage(1); }} className="h-10 min-w-0 rounded-lg border border-white/10 bg-[#151515] px-3 text-xs text-white/75" />
                <input aria-label="To date" type="date" value={toDate} onChange={(event) => { setToDate(event.target.value); setPage(1); }} className="h-10 min-w-0 rounded-lg border border-white/10 bg-[#151515] px-3 text-xs text-white/75" />
              </div>
            </div>
            {isLoading ? <div className="space-y-3 p-5 sm:p-7" aria-label="Loading transactions">{[0, 1, 2].map((item) => <div key={item} className="h-16 animate-pulse rounded-xl bg-white/[0.04]" />)}</div>
              : error && balance === null ? <p className="p-5 text-sm text-white/60">Transaction history unavailable.</p>
              : pageItems.length === 0 ? <div className="px-5 py-12 text-center sm:px-7"><div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-white/[0.04] text-white/40"><Wallet size={21} /></div><h3 className="mt-4 text-sm font-bold text-white/80">{transactions.length ? 'No matching transactions' : 'No transactions yet'}</h3><p className="mt-1 text-xs text-white/40">{transactions.length ? 'Change the filters or search terms.' : 'Your top-ups and wallet activity will appear here.'}</p></div>
              : <div className="divide-y divide-white/[0.06]">{pageItems.map((transaction) => {
                const isCredit = transaction.type === 'credit';
                const Icon = isCredit ? ArrowDownLeft : ArrowUpRight;
                const expanded = expandedId === transaction.id;
                return <article key={transaction.id} className="px-5 py-4 sm:px-7"><button type="button" aria-expanded={expanded} onClick={() => setExpandedId(expanded ? null : transaction.id)} className="flex w-full flex-col gap-3 text-left sm:flex-row sm:items-center"><div className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl ${isCredit ? 'bg-[#B6FF00]/10 text-[#B6FF00]' : 'bg-white/[0.06] text-white/75'}`}><Icon size={19} /></div><div className="min-w-0 flex-1"><div className="flex flex-wrap items-center gap-2"><h3 className="truncate text-sm font-bold text-white">{transaction.title || 'Wallet transaction'}</h3><span className="rounded-full bg-white/[0.06] px-2 py-0.5 text-[10px] font-semibold capitalize text-white/50">{transaction.status}</span></div><p className="mt-1 text-xs text-white/40">{formatDate(transaction.createdAt)}{transaction.referenceId ? ` · ${transaction.referenceId}` : ''}</p></div><p className={`text-sm font-extrabold tabular-nums ${isCredit ? 'text-[#B6FF00]' : 'text-white'}`}>{isCredit ? '+' : '−'} {formatPrice(transaction.amount)}</p></button>
                  {expanded && <div className="mt-3 grid gap-2 rounded-xl bg-white/[0.03] p-3 pl-4 text-xs text-white/50 sm:ml-14 sm:grid-cols-2"><p>Reference: <span className="text-white/80">{transaction.referenceId || transaction.id}</span></p><p>Status: <span className="capitalize text-white/80">{transaction.status}</span></p><p>Balance after transaction: <span className="font-bold text-white/80">{formatPrice(transaction.balanceAfter)}</span></p></div>}
                </article>;
              })}</div>}
            {!isLoading && filteredTransactions.length > PAGE_SIZE && <div className="flex items-center justify-between border-t border-white/[0.07] px-5 py-4 text-xs sm:px-7"><span className="text-white/40">Page {page} of {pageCount}</span><div className="flex gap-2"><button type="button" disabled={page <= 1} onClick={() => setPage((value) => value - 1)} className="rounded-lg border border-white/10 px-3 py-2 disabled:opacity-40">Previous</button><button type="button" disabled={page >= pageCount} onClick={() => setPage((value) => value + 1)} className="rounded-lg border border-white/10 px-3 py-2 disabled:opacity-40">Next</button></div></div>}
          </section>
  );
  return (
    <div className="portal-wallet">
      <main>
        <div className="mx-auto max-w-[1180px]">
          {mobile ? <WalletMobile {...{ name, balance, formatPrice, isLoading, messages, error, transactions,
            formatDate, topup, history, isReviewing, loadWallet }} /> : <>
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

      {isReviewing && <div className="fixed inset-0 z-[60] flex items-end justify-center bg-black/75 p-0 backdrop-blur-sm sm:items-center sm:p-5" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !isSubmitting) setIsReviewing(false); }}>
        <section role="dialog" aria-modal="true" aria-labelledby="wallet-payment-review-title" className="w-full max-w-lg rounded-t-[28px] border border-white/10 bg-[#111111] p-5 shadow-2xl sm:rounded-[28px] sm:p-7">
          <div className="flex items-start justify-between"><div><p className="text-xs font-bold uppercase tracking-[0.18em] text-[#B6FF00]">Review payment</p><h2 id="wallet-payment-review-title" className="mt-2 text-2xl font-extrabold">Add to your wallet</h2></div><button type="button" disabled={isSubmitting} onClick={() => setIsReviewing(false)} aria-label="Close review" className="rounded-full bg-white/[0.06] p-2 text-white/70 disabled:opacity-40"><X size={18} /></button></div>
          <p className="mt-2 text-sm text-white/50">One last look before you top up.</p>
          <div className="mt-6 rounded-2xl bg-[#B6FF00] p-5 text-black"><p className="text-xs font-bold tracking-widest text-black/55">ADDING TO YOUR WALLET</p><p className="mt-3 text-3xl font-black">{formatPrice(Number(amountText))}</p><p className="mt-1 text-xs text-black/55">LKR · FitPod wallet</p></div>
          <div className="mt-4 rounded-2xl border border-white/10 bg-white/[0.025] p-5"><div className="flex justify-between text-sm"><span className="text-white/50">Payment method</span><strong>PayHere</strong></div><div className="my-4 h-px bg-white/10"/><div className="flex justify-between text-sm font-bold"><span>Total to pay</span><span className="text-[#B6FF00]">{formatPrice(Number(amountText))}</span></div></div>
          <p className="mt-4 text-center text-xs text-white/40">Your wallet is credited after payment is confirmed.</p>
          <button type="button" disabled={isSubmitting} onClick={startPayHereCheckout} className="mt-5 flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#B6FF00] px-5 py-3 text-sm font-extrabold text-black disabled:opacity-50">{isSubmitting ? <LoaderCircle size={18} className="animate-spin" /> : <CreditCard size={18} />}{isSubmitting ? 'Connecting to PayHere…' : 'Confirm payment'}</button>
          <p className="mt-3 text-center text-[11px] text-white/40">Secure checkout · Processed by PayHere</p>
        </section>
      </div>}
    </div>
  );
};

export default WalletPage;
