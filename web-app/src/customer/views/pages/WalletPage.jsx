import React from 'react';
import {
  AlertCircle,
  ArrowDownLeft,
  ArrowUpRight,
  CheckCircle2,
  Clock3,
  CreditCard,
  LoaderCircle,
  Plus,
  RefreshCw,
  ShieldCheck,
  Wallet,
} from 'lucide-react';
import Header from '../components/Header';
import Footer from '../components/Footer';
import useWalletViewModel from '../../viewmodels/useWalletViewModel';

const noticeStyles = {
  success: 'border-[#B6FF00]/20 bg-[#B6FF00]/[0.08] text-[#D8FFA0]',
  pending: 'border-blue-400/20 bg-blue-400/[0.08] text-blue-100',
  info: 'border-white/10 bg-white/[0.04] text-white/80',
  error: 'border-red-400/20 bg-red-400/[0.08] text-red-100',
};

const WalletPage = () => {
  const {
    balance,
    transactions,
    amountText,
    presetAmounts,
    isLoading,
    isSubmitting,
    error,
    notice,
    formatPrice,
    loadWallet,
    selectPreset,
    handleAmountChange,
    startPayHereCheckout,
  } = useWalletViewModel();

  return (
    <div className="min-h-screen bg-[#050605] text-white">
      <Header />

      <main className="min-h-screen bg-[radial-gradient(ellipse_at_50%_0%,rgba(182,255,0,0.055),transparent_38%)] px-4 pb-16 pt-[112px] sm:px-7 sm:pt-[124px] lg:px-10">
        <div className="mx-auto max-w-[1180px]">
          <div className="mb-8 flex flex-col gap-5 sm:mb-10 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <div className="mb-3 inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/[0.035] px-3 py-1.5 text-[10px] font-bold uppercase tracking-[0.2em] text-white/50">
                <Wallet size={13} className="text-[#B6FF00]" /> Customer wallet
              </div>
              <h1 className="text-3xl font-extrabold tracking-[-0.04em] sm:text-4xl">
                Your wallet<span className="text-[#B6FF00]">.</span>
              </h1>
              <p className="mt-2 text-sm text-white/55 sm:text-base">
                Manage your FitPod balance and payment activity.
              </p>
            </div>

            <button
              type="button"
              onClick={loadWallet}
              disabled={isLoading}
              className="inline-flex min-h-11 items-center justify-center gap-2 self-start rounded-xl border border-white/10 bg-white/[0.035] px-4 text-sm font-semibold text-white/75 transition hover:border-[#B6FF00]/30 hover:text-white disabled:cursor-wait disabled:opacity-50 sm:self-auto"
            >
              <RefreshCw size={15} className={isLoading ? 'animate-spin' : ''} />
              Refresh balance
            </button>
          </div>

          {notice && (
            <div
              role="status"
              className={`mb-6 flex items-start gap-3 rounded-2xl border px-4 py-3.5 text-sm ${
                noticeStyles[notice.type] || noticeStyles.info
              }`}
            >
              {notice.type === 'success' ? (
                <CheckCircle2 size={18} className="mt-0.5 shrink-0" />
              ) : notice.type === 'pending' ? (
                <Clock3 size={18} className="mt-0.5 shrink-0" />
              ) : (
                <AlertCircle size={18} className="mt-0.5 shrink-0" />
              )}
              <p>{notice.text}</p>
            </div>
          )}

          {error && (
            <div
              role="alert"
              className="mb-6 flex items-start gap-3 rounded-2xl border border-red-400/20 bg-red-400/[0.08] px-4 py-3.5 text-sm text-red-100"
            >
              <AlertCircle size={18} className="mt-0.5 shrink-0" />
              <div className="flex-1">{error}</div>
              <button
                type="button"
                onClick={loadWallet}
                className="shrink-0 font-bold text-white underline underline-offset-4"
              >
                Retry
              </button>
            </div>
          )}

          <div className="grid gap-5 lg:grid-cols-[1.1fr_0.9fr] lg:gap-6">
            <section className="relative min-h-[270px] overflow-hidden rounded-[28px] bg-[#B6FF00] p-6 text-black shadow-[0_18px_60px_rgba(182,255,0,0.08)] sm:p-8">
              <div className="pointer-events-none absolute -right-14 -top-20 h-64 w-64 rounded-full border border-black/[0.08]" />
              <div className="pointer-events-none absolute -right-2 -top-9 h-44 w-44 rounded-full border border-black/[0.08]" />
              <div className="relative flex h-full flex-col justify-between gap-12">
                <div className="flex items-center justify-between gap-4">
                  <div>
                    <p className="text-[11px] font-extrabold uppercase tracking-[0.2em] text-black/55">
                      Available balance
                    </p>
                    <p className="mt-2 text-sm font-semibold text-black/65">
                      LKR · FitPod wallet
                    </p>
                  </div>
                  <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-black/[0.08]">
                    <Wallet size={23} strokeWidth={1.8} />
                  </div>
                </div>

                <div>
                  <p className="text-xs font-bold text-black/50">WALLET TOTAL</p>
                  <p className="mt-2 break-words text-[clamp(2rem,6vw,3.5rem)] font-black leading-none tracking-[-0.055em]">
                    {isLoading ? 'Loading…' : formatPrice(balance)}
                  </p>
                  <p className="mt-4 text-xs font-medium text-black/55">
                    Your wallet is credited after PayHere confirms a payment.
                  </p>
                </div>
              </div>
            </section>

            <section className="rounded-[28px] border border-white/[0.09] bg-[#101210] p-5 sm:p-7">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <p className="text-xs font-bold uppercase tracking-[0.18em] text-[#B6FF00]">
                    Add funds
                  </p>
                  <h2 className="mt-2 text-xl font-extrabold tracking-tight sm:text-2xl">
                    Top up your wallet
                  </h2>
                </div>
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#B6FF00]/10 text-[#B6FF00]">
                  <Plus size={20} />
                </div>
              </div>

              <p className="mt-2 text-sm leading-6 text-white/50">
                Choose an amount or enter a custom top-up.
              </p>

              <div className="mt-5 grid grid-cols-2 gap-2 sm:grid-cols-3">
                {presetAmounts.map((amount) => {
                  const isSelected = Number(amountText) === amount;
                  return (
                    <button
                      key={amount}
                      type="button"
                      onClick={() => selectPreset(amount)}
                      className={`min-h-11 rounded-xl border px-3 text-sm font-bold transition ${
                        isSelected
                          ? 'border-[#B6FF00]/70 bg-[#B6FF00]/10 text-[#B6FF00]'
                          : 'border-white/[0.08] bg-white/[0.025] text-white/70 hover:border-white/20 hover:text-white'
                      }`}
                    >
                      Rs. {amount.toLocaleString('en-LK')}
                    </button>
                  );
                })}
              </div>

              <label
                htmlFor="wallet-topup-amount"
                className="mb-2 mt-5 block text-xs font-bold text-white/60"
              >
                Custom amount (LKR)
              </label>
              <div className="flex min-h-12 items-center rounded-xl border border-white/10 bg-black/30 px-4 focus-within:border-[#B6FF00]/60">
                <span className="mr-3 text-sm font-bold text-white/40">Rs.</span>
                <input
                  id="wallet-topup-amount"
                  type="text"
                  inputMode="numeric"
                  autoComplete="off"
                  value={amountText}
                  onChange={handleAmountChange}
                  placeholder="Enter amount"
                  className="w-full bg-transparent py-3 text-sm font-bold text-white outline-none placeholder:font-normal placeholder:text-white/25"
                />
                <span className="ml-3 text-[10px] font-bold tracking-widest text-white/35">
                  LKR
                </span>
              </div>
              <p className="mt-2 text-[11px] text-white/35">
                Maximum top-up: Rs. 1,000,000
              </p>

              <button
                type="button"
                onClick={startPayHereCheckout}
                disabled={isSubmitting || isLoading || Number(amountText) <= 0}
                className="mt-5 flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#B6FF00] px-5 py-3 text-sm font-extrabold text-black transition hover:bg-white disabled:cursor-not-allowed disabled:bg-[#B6FF00]/40"
              >
                {isSubmitting ? (
                  <LoaderCircle size={18} className="animate-spin" />
                ) : (
                  <CreditCard size={18} />
                )}
                {isSubmitting ? 'Connecting to PayHere…' : 'Continue with PayHere'}
              </button>

              <div className="mt-4 flex items-center justify-center gap-2 text-[11px] text-white/40">
                <ShieldCheck size={14} className="text-[#B6FF00]/80" />
                Secure checkout · Processed by PayHere
              </div>
            </section>
          </div>

          <section className="mt-6 overflow-hidden rounded-[28px] border border-white/[0.09] bg-[#101210]">
            <div className="flex flex-col gap-3 border-b border-white/[0.07] px-5 py-5 sm:flex-row sm:items-center sm:justify-between sm:px-7">
              <div>
                <p className="text-xs font-bold uppercase tracking-[0.18em] text-white/40">
                  Wallet activity
                </p>
                <h2 className="mt-1 text-xl font-extrabold tracking-tight">
                  Recent transactions
                </h2>
              </div>
              <span className="self-start rounded-full border border-white/10 px-3 py-1.5 text-xs font-semibold text-white/45 sm:self-auto">
                Latest {transactions.length}
              </span>
            </div>

            {isLoading ? (
              <div className="flex min-h-36 items-center justify-center gap-3 text-sm text-white/50">
                <LoaderCircle size={18} className="animate-spin text-[#B6FF00]" />
                Loading wallet activity…
              </div>
            ) : transactions.length === 0 ? (
              <div className="px-5 py-12 text-center sm:px-7">
                <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-white/[0.04] text-white/40">
                  <Wallet size={21} />
                </div>
                <h3 className="mt-4 text-sm font-bold text-white/80">
                  No transactions yet
                </h3>
                <p className="mt-1 text-xs text-white/40">
                  Your top-ups and wallet activity will appear here.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-white/[0.06]">
                {transactions.map((transaction) => {
                  const isCredit = transaction.type === 'credit';
                  const Icon = isCredit ? ArrowDownLeft : ArrowUpRight;
                  const createdAt = transaction.createdAt
                    ? new Date(transaction.createdAt).toLocaleString('en-LK', {
                        dateStyle: 'medium',
                        timeStyle: 'short',
                      })
                    : 'Date unavailable';

                  return (
                    <article
                      key={transaction.id}
                      className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center sm:px-7"
                    >
                      <div
                        className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl ${
                          isCredit
                            ? 'bg-[#B6FF00]/10 text-[#B6FF00]'
                            : 'bg-white/[0.06] text-white/75'
                        }`}
                      >
                        <Icon size={19} />
                      </div>

                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="truncate text-sm font-bold text-white">
                            {transaction.title}
                          </h3>
                          <span className="rounded-full bg-white/[0.06] px-2 py-0.5 text-[10px] font-semibold capitalize text-white/50">
                            {transaction.status}
                          </span>
                        </div>
                        <p className="mt-1 text-xs text-white/40">
                          {createdAt}
                          {transaction.referenceId ? ` · ${transaction.referenceId}` : ''}
                        </p>
                      </div>

                      <p
                        className={`text-sm font-extrabold tabular-nums ${
                          isCredit ? 'text-[#B6FF00]' : 'text-white'
                        }`}
                      >
                        {isCredit ? '+' : '−'} {formatPrice(transaction.amount)}
                      </p>
                    </article>
                  );
                })}
              </div>
            )}
          </section>

          <p className="mx-auto mt-5 max-w-2xl text-center text-[11px] leading-5 text-white/30">
            Wallet balance updates only after the payment notification is verified by FitPod.
          </p>
        </div>
      </main>

      <Footer />
    </div>
  );
};

export default WalletPage;
