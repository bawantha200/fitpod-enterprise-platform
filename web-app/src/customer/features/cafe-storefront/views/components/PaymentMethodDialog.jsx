/**
 * PaymentMethodDialog.jsx  (View component)
 * Collects payment-method context for the Café order request. Payment
 * processing and wallet balance are owned by the Payment module.
 */
import CustomerDialog from './CustomerDialog';
import { PAYMENT_METHODS, PAYMENT_METHOD_LABELS } from '../../../../../shared/models/cafe/cafeOrder.js';
export default function PaymentMethodDialog({ selected, onSelect, onClose }) {
  const options = [
    { method: PAYMENT_METHODS.WALLET, detail: 'Confirm the final price before payment.' },
    { method: PAYMENT_METHODS.ONLINE, detail: 'Confirm the final price before payment.' },
  ];

  return (
    <CustomerDialog title="Preferred payment method" onClose={onClose}>
      <div role="radiogroup" aria-label="Payment method" className="space-y-3">
        {options.map((option) => {
          const isSelected = option.method === selected;
          return (
            <button
              key={option.method}
              type="button"
              role="radio"
              aria-checked={isSelected}
              aria-label={PAYMENT_METHOD_LABELS[option.method]}
              onClick={() => onSelect(option.method)}
              className={`flex w-full items-center rounded-xl border p-4 text-left transition focus-visible:outline-2 focus-visible:outline-[#b6ff00] ${
                isSelected ? 'border-[#b6ff00] bg-[#222222]' : 'border-[#303030] bg-[#171717] hover:border-[#b6ff00]'
              }`}
            >
              <span aria-hidden="true" className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2 ${isSelected ? 'border-[#b6ff00]' : 'border-[#777777]'}`}>
                {isSelected && <span className="h-2.5 w-2.5 rounded-full bg-[#b6ff00]" />}
              </span>
              <span className="ml-3">
                <span className="block text-sm font-semibold">{PAYMENT_METHOD_LABELS[option.method]}</span>
                <span className="mt-0.5 block text-xs text-[#a0a0a0]">{option.detail}</span>
              </span>
            </button>
          );
        })}
      </div>
    </CustomerDialog>
  );
}
