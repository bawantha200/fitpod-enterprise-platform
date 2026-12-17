/**
 * CafeItemCard.jsx  (View component)
 * One drink or bowl on the menu, as in Figma: picture, name, short
 * description and size, price, and a "- 0 +" control right on the card.
 * Clicking the picture or name opens the details. Unavailable items are
 * dimmed and cannot be added.
 */
import ItemImage from '../../../../../shared/components/MenuItemImage';
import QuantityStepper from '../../../../../shared/components/QuantityStepper';
import { MAX_QUANTITY_PER_ITEM } from '../../../../../shared/models/cafeOrderLimits.js';
import { formatCurrency } from '../../../../../shared/utils/formatCurrency.js';

export default function CafeItemCard({ item, quantityInCart, onOpen, onChangeQuantity }) {
  return (
    <article aria-label={item.name} className={`overflow-hidden rounded-2xl border border-[#303030] bg-[#171717] ${item.isAvailable ? '' : 'opacity-60'}`}>
      <button
        type="button"
        onClick={() => onOpen(item)}
        aria-label={`${item.name}, ${formatCurrency(item.price)}${item.isAvailable ? '' : ', unavailable'}. Open details`}
        className="block w-full text-left focus-visible:outline-2 focus-visible:outline-[#b6ff00]"
      >
        <ItemImage item={item} className="h-32 md:h-40" />
        <div className="px-3 pt-3">
          <h3 className="truncate text-sm font-bold">{item.name}</h3>
          <p className="mt-1 truncate text-[11px] text-[#a0a0a0]">
            {item.description}{item.sizeMl ? ` · ${item.sizeMl} ml` : ''}
          </p>
          <p className="mt-2 text-sm font-bold text-[#b6ff00]">{formatCurrency(item.price)}</p>
        </div>
      </button>

      <div className="px-3 pb-2 pt-1">
        {item.isAvailable ? (
          <QuantityStepper
            wide
            min={0}
            value={quantityInCart}
            max={MAX_QUANTITY_PER_ITEM}
            label={item.name}
            onDecrease={() => onChangeQuantity(item, -1)}
            onIncrease={() => onChangeQuantity(item, 1)}
          />
        ) : (
          <p className="py-3 text-center text-xs font-semibold text-[#ff6b6b]">Unavailable</p>
        )}
      </div>
    </article>
  );
}
