/**
 * QuantityStepper.jsx  (View component)
 * A "- 2 +" control (minus white, plus lime, as in Figma).
 *   wide  - stretches across a menu card (minus left, number centre, plus right)
 *   min   - the lowest number (0 lets the minus take an item out of the cart)
 *   label - the item name, used only for screen readers
 */
import { Minus, Plus } from 'lucide-react';

export default function QuantityStepper({ value, min = 1, max, label, wide = false, onDecrease, onIncrease }) {
  const buttonClass =
    'p-2.5 transition disabled:cursor-not-allowed disabled:opacity-35 focus-visible:outline-2 focus-visible:outline-[#b6ff00]';

  return (
    <div role="group" aria-label={`Quantity of ${label}`} className={`flex items-center ${wide ? 'justify-between' : 'gap-1'}`}>
      <button type="button" className={`${buttonClass} text-white`} disabled={value <= min} onClick={onDecrease} aria-label={`Decrease quantity of ${label}`}>
        <Minus size={18} aria-hidden="true" />
      </button>
      <span className="min-w-6 text-center text-sm font-bold" aria-live="polite">
        {value}
      </span>
      <button type="button" className={`${buttonClass} text-[#b6ff00]`} disabled={value >= max} onClick={onIncrease} aria-label={`Increase quantity of ${label}`}>
        <Plus size={18} aria-hidden="true" />
      </button>
    </div>
  );
}
