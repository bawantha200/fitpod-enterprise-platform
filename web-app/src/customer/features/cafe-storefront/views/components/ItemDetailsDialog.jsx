/**
 * ItemDetailsDialog.jsx  (View component)
 * One drink in detail: picture, price, size, description, a quantity
 * control and the "Add to cart" button. Covers View Menu Item Details
 * and Specify Item Quantity.
 */
import { useState } from 'react';
import CustomerDialog from './CustomerDialog';
import ItemImage from '../../../../../shared/components/MenuItemImage';
import QuantityStepper from '../../../../../shared/components/QuantityStepper';
import useCafeCart from '../../viewmodels/useCafeCart';
import { MAX_QUANTITY_PER_ITEM } from '../../../../../shared/models/cafeOrderLimits.js';
import { formatCurrency } from '../../../../../shared/utils/formatCurrency.js';

export default function ItemDetailsDialog({ item, categoryName, onClose }) {
  const [quantity, setQuantity] = useState(1);
  const cart = useCafeCart();
  const alreadyInCart = cart.quantityOf(item.id);
  const remaining = MAX_QUANTITY_PER_ITEM - alreadyInCart;
  const selectedQuantity = Math.min(quantity, remaining);

  const handleAdd = () => {
    cart.addItem(item, selectedQuantity);
    onClose();
  };

  return (
    <CustomerDialog title={item.name} onClose={onClose}>
      <div className="overflow-hidden rounded-2xl">
        <ItemImage item={item} className="h-48" />
      </div>

      <p className="mt-4 text-[10px] font-extrabold tracking-wider text-[#b6ff00]">{(categoryName ?? '').toUpperCase()}</p>
      <div className="mt-2 flex items-center justify-between">
        <span className="text-lg font-bold text-[#b6ff00]">{formatCurrency(item.price)}</span>
        {item.sizeMl ? <span className="text-xs text-[#a0a0a0]">{item.sizeMl} ml</span> : null}
      </div>
      <p className="mt-3 text-sm leading-6 text-[#a0a0a0]">{item.description || 'No description.'}</p>

      {!item.isAvailable ? (
        <p className="mt-5 text-sm font-semibold text-[#ff6b6b]">This item is currently unavailable.</p>
      ) : (
        <>
          <div className="mt-5 flex items-center justify-between rounded-2xl border border-[#303030] bg-[#0a0a0a] p-4">
            <div>
              <p className="text-sm font-semibold">Quantity</p>
              {alreadyInCart > 0 && <p className="mt-1 text-[11px] text-[#a0a0a0]">{alreadyInCart} already in your cart</p>}
            </div>
            <QuantityStepper
              value={selectedQuantity}
              max={remaining}
              label={item.name}
              onDecrease={() => setQuantity((q) => Math.max(q - 1, 1))}
              onIncrease={() => setQuantity((q) => Math.min(q + 1, remaining))}
            />
          </div>
          <button
            type="button"
            onClick={handleAdd}
            aria-label={`Add ${selectedQuantity} to cart, ${formatCurrency(item.price * selectedQuantity)}`}
            className="mt-4 flex h-14 w-full items-center justify-center rounded-xl bg-[#b6ff00] font-extrabold text-black transition hover:bg-[#c8ff3d] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#b6ff00]"
          >
            Add to cart · {formatCurrency(item.price * selectedQuantity)}
          </button>
        </>
      )}
    </CustomerDialog>
  );
}
