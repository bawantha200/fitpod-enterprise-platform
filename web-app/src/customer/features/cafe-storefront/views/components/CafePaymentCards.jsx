import { CreditCard, Wallet } from 'lucide-react';

const amount = value => 'Rs. ' + value.toLocaleString('en-LK', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export default function CafePaymentCards({ funds, total, selected, onSelect, locked, quoted }) {
  const inactive = funds.details?.status === 'INACTIVE';
  const balance = funds.balance;
  const difference = balance == null ? null : (Math.round(balance * 100) - Math.round(total * 100)) / 100;
  return <fieldset className="my-5 min-w-0 space-y-3">
    <legend className="mb-2 text-sm font-bold text-white">Payment method</legend>
    {['wallet','online'].map(method => {
      const wallet = method === 'wallet';
      const active = selected === method;
      const Icon = wallet ? Wallet : CreditCard;
      return <label key={method} className={'flex items-start gap-3 rounded-2xl border p-4 transition-colors focus-within:ring-2 focus-within:ring-white ' +
        (locked ? 'cursor-default ' : 'cursor-pointer ') + (active ? 'border-[#b6ff00] bg-[#161d0b]' : 'border-[#393939] bg-[#111]')}>
        <Icon size={21} className={active ? 'shrink-0 text-[#b6ff00]' : 'shrink-0 text-white'} />
        <span className="min-w-0 flex-1 text-sm text-white">
          <strong>{wallet ? 'FitPod Wallet' : 'PayHere Card Payment'}</strong>
          {wallet ? <span className="mt-1 block text-xs leading-5 text-[#ccc]" aria-live="polite">
            {inactive ? 'Wallet inactive. Wallet payments are unavailable.' : funds.isLoading ? 'Checking balance…' : balance == null ? 'Balance unavailable' : 'Available: ' + amount(balance)}
            {difference != null && <span className={'block ' + (difference < 0 ? 'text-[#ffb887]' : '')}>
              {quoted ? '' : 'Estimated '}{difference < 0 ? 'Short by ' : 'Remaining: '}{amount(Math.abs(difference))}
            </span>}
          </span> : <span className="mt-1 block text-xs text-[#ccc]">Pay securely by debit or credit card</span>}
        </span>
        <input type="radio" name="cafe-method" aria-label={wallet ? 'FitPod Wallet' : 'PayHere Card Payment'}
          checked={active} disabled={locked || (wallet && inactive)} onChange={() => onSelect(method)} className="mt-0.5 size-4 shrink-0 accent-[#b6ff00]" />
      </label>;
    })}
    {selected === 'wallet' && !inactive && !locked && !funds.isLoading && <>
      {difference != null && difference < 0 && <p className="text-xs leading-5 text-[#ffb887]">
        Insufficient funds. <a href="/wallet?checkout=cafe" target="_blank" rel="noopener noreferrer" className="font-bold text-[#b6ff00] underline">Top Up Wallet</a>
        {' '}in a new tab, then return here to confirm.
      </p>}
      <button type="button" className="text-xs font-bold text-[#b6ff00]" onClick={funds.loadWallet}>Refresh balance</button>
    </>}
  </fieldset>;
}
