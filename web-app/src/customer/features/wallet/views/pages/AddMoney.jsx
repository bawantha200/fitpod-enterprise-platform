import { useRef } from 'react';
import { Lock, Plus } from 'lucide-react';
import { presets, validAmount } from '../../models/topup';

function Cards() {
  return <div aria-label="Card payments" className="mt-5 flex justify-center gap-2 text-xs font-extrabold">
    <span className="grid h-8 w-14 place-items-center rounded-md bg-white italic text-blue-800">VISA</span>
    <span aria-label="Mastercard" className="flex h-8 w-14 items-center justify-center rounded-md bg-white">
      <span className="size-4 rounded-full bg-red-600" /><span className="-ml-2 size-4 rounded-full bg-orange-500" />
    </span>
    <span className="grid h-8 w-14 place-items-center rounded-md bg-blue-600 text-white">AMEX</span>
    <span className="grid h-8 w-16 place-items-center rounded-md border-b-4 border-orange-400 bg-white text-[9px] text-black">DISCOVER</span>
  </div>;
}

export default function AddMoney({ mobile, amountText, custom, formatPrice, selectPreset, handleAmountChange,
  openPaymentReview, disabled }) {
  const input = useRef(null);
  const valid = validAmount(amountText);
  return <section className="rounded-[28px] border border-white/10 bg-[#101210] p-7">
    <form style={mobile ? { paddingBottom: 'env(safe-area-inset-bottom)' } : undefined}
      onSubmit={event => { event.preventDefault(); if (valid && !disabled) openPaymentReview(); }}>
      <div className="flex items-center justify-between">
        <h2 className="text-[25px] font-extrabold">{mobile ? 'Add Money' : 'Top up your wallet'}</h2>
        {!mobile && <Plus className="text-[#B6FF00]" />}
      </div>
      <p className="mt-2 text-sm text-gray-400">Add funds to your FitPod wallet.</p>
      <fieldset disabled={disabled} className="mt-6 min-w-0 disabled:opacity-60">
        <legend className="mb-3 text-sm font-bold">Choose an amount</legend>
        <div className={mobile ? 'grid grid-cols-2 gap-3' : 'grid grid-cols-2 gap-2 xl:grid-cols-3'}>
          {[...presets, null].map(value => {
            const selected = value === null ? custom : !custom && String(value) === amountText;
            return <button type="button" key={value ?? 'custom'} aria-pressed={selected}
              onClick={() => { selectPreset(value); if (value === null) input.current.focus(); }}
              className={'min-h-14 rounded-xl border px-1 text-xs font-bold sm:text-sm ' +
                (selected ? 'border-[#B6FF00] bg-[#B6FF00]/10 text-[#B6FF00]' : 'border-[#333] bg-[#1A1A1A]')}>
              {value === null ? 'Custom Amount' : formatPrice(value)}
            </button>;
          })}
        </div>
        <label htmlFor="wallet-topup-amount" className="mt-6 mb-3 block text-sm font-bold">Amount</label>
        <div className="flex items-center gap-3 rounded-xl border border-[#383838] bg-[#1A1A1A] p-4 focus-within:border-[#B6FF00]">
          <span className="font-bold text-gray-400">Rs.</span>
          <input ref={input} id="wallet-topup-amount" type="text" inputMode="numeric" autoComplete="off"
            aria-describedby="wallet-limits" aria-invalid={Boolean(amountText && !valid)}
            value={amountText} onChange={handleAmountChange} placeholder="0"
            className="min-w-0 flex-1 text-lg font-bold text-white outline-none" />
          <span className="text-xs font-semibold text-gray-400">LKR</span>
        </div>
        <p id="wallet-limits" className={'mt-2 text-xs ' + (amountText && !valid ? 'text-red-200' : 'text-gray-400')}>
          Enter whole rupees from Rs. 1 to Rs. 1,000,000.
        </p>
        {mobile && <>
          <p className="mt-5 text-xs leading-5 text-gray-400">Use your credit or debit card to add money through PayHere.</p>
          <Cards />
        </>}
        <div className="mt-6 flex flex-wrap justify-between gap-2 rounded-xl border border-[#333] bg-[#1A1A1A] p-4 text-sm">
          <span className="text-gray-400">You’re adding</span>
          <strong className="text-[#B6FF00]">{valid ? formatPrice(Number(amountText)) : '—'}</strong>
        </div>
        <button type="submit" disabled={!valid || disabled}
          className="mt-5 flex min-h-14 w-full items-center justify-center gap-2 rounded-xl bg-[#B6FF00] text-sm font-extrabold text-black disabled:opacity-40">
          Continue to review <Lock size={17} />
        </button>
        <p className="mt-4 text-center text-xs text-gray-400">Secure checkout · Processed by PayHere</p>
      </fieldset>
    </form>
  </section>;
}
