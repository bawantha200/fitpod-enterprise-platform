/**
 * CafeItemCard.jsx  (View component)
 * One drink or bowl on the menu, as in Figma: picture, name, short
 * description and size, price, and a "- 0 +" control right on the card.
 * Clicking the picture or name opens the details. Unavailable items are
 * dimmed and cannot be added.
 */
import ItemImage from '../../../../../shared/components/MenuItemImage';
import QuantityStepper from '../../../../../shared/components/QuantityStepper';
import { ShoppingCart } from 'lucide-react';
import { MAX_QUANTITY_PER_ITEM } from '../../../../../shared/models/cafeOrderLimits.js';
import { formatCurrency } from '../../../../../shared/utils/formatCurrency.js';

export default function CafeItemCard({ item, quantityInCart, onOpen, onChangeQuantity, showOrdering = true, premium = false }) {
  return (
    <article aria-label={item.name} className={`group overflow-hidden border bg-[#171717] transition duration-200 motion-reduce:transition-none ${premium || showOrdering ? 'rounded-xl border-white/10 shadow-[0_14px_38px_rgba(0,0,0,0.22)] hover:-translate-y-0.5 hover:border-[#b6ff00]/45' : 'rounded-2xl border-[#303030]'} ${item.isAvailable ? '' : 'opacity-60'}`}>
      <button
        type="button"
        onClick={() => onOpen(item)}
        aria-label={`${item.name}, ${formatCurrency(item.price)}${item.isAvailable ? '' : ', unavailable'}. Open details`}
        className="block w-full text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#b6ff00]"
      >
        <ItemImage item={item} className={`${premium || showOrdering ? 'aspect-[4/3] h-auto' : 'h-32 md:h-40'} transition duration-300 group-hover:scale-[1.02] motion-reduce:transition-none`} />
        <div className={`${premium || showOrdering ? 'px-4 pb-1 pt-4' : 'px-3 pt-3'}`}>
          <h3 className="truncate text-sm font-bold">{item.name}</h3>
          <p className="mt-1 truncate text-[11px] text-[#a0a0a0]">
            {item.description}{item.sizeMl ? ` · ${item.sizeMl} ml` : ''}
          </p>
          <p className="mt-3 text-sm font-bold text-[#b6ff00]">{formatCurrency(item.price)}</p>
        </div>
      </button>

      {showOrdering && <div className={`${premium || showOrdering ? 'px-4 pb-4 pt-3' : 'px-3 pb-2 pt-1'}`}>
        {item.isAvailable ? (
          premium && quantityInCart === 0 ? (
            <button
              type="button"
              onClick={() => onChangeQuantity(item, 1)}
              aria-label={`Add ${item.name} to cart`}
              className="flex h-11 w-full items-center justify-center gap-2 rounded-lg bg-[#b6ff00] px-3 text-sm font-extrabold text-black transition hover:bg-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#b6ff00] motion-reduce:transition-none"
            >
              <ShoppingCart size={17} aria-hidden="true" />
              Add to Cart
            </button>
          ) : (
            <div className="h-11">
              <QuantityStepper
                wide
                min={0}
                value={quantityInCart}
                max={MAX_QUANTITY_PER_ITEM}
                label={item.name}
                onDecrease={() => onChangeQuantity(item, -1)}
                onIncrease={() => onChangeQuantity(item, 1)}
              />
            </div>
          )
        ) : (
          <p className="flex h-11 items-center justify-center text-xs font-semibold text-[#ff6b6b]">Unavailable</p>
        )}
      </div>}
    </article>
  );
}
