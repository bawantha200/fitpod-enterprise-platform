/**
 * CartSummaryBar.jsx  (View component)
 * The card that stays at the bottom of the menu: "3 items in your
 * cart", the total, and the lime "View Cart" button (as in Figma).
 * The page only shows it when the cart is not empty.
 */
import { ShoppingBag } from 'lucide-react';
import { formatCurrency } from '../../../../../shared/utils/cafeFormatters.js';

export default function CartSummaryBar({ itemCount, total, onView }) {
  const itemsText = `${itemCount} ${itemCount === 1 ? 'item' : 'items'}`;

  return (
    <div className="sticky bottom-4 z-20 mt-8">
      <div className="rounded-2xl border border-[#303030] bg-[#171717] p-4 shadow-xl shadow-black/60 sm:flex sm:items-center sm:justify-between sm:gap-6">
        <div className="flex items-center justify-between sm:block">
          <p className="text-sm">{itemsText} in your cart</p>
          <p className="text-xl font-extrabold text-[#b6ff00] sm:mt-1">{formatCurrency(total)}</p>
        </div>
        <button
          type="button"
          onClick={onView}
          aria-label={`View cart, ${itemsText}, ${formatCurrency(total)}`}
          className="mt-3 flex h-14 w-full items-center justify-center gap-2 rounded-xl bg-[#b6ff00] font-extrabold text-black transition hover:bg-[#c8ff3d] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#b6ff00] sm:mt-0 sm:w-64"
        >
          View Cart
          <ShoppingBag size={20} aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}
