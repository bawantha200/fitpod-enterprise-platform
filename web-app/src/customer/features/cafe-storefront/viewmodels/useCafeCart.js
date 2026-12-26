/**
 * useCafeCart.js  (ViewModel layer)
 * ------------------------------------------------------------------
 * Lets any page read and change the cart:
 *   const { lines, itemCount, total, addItem, ... } = useCafeCart();
 * The page redraws by itself whenever the cart changes.
 * ------------------------------------------------------------------
 */
import { useMemo, useSyncExternalStore } from 'react';
import { calculateCartTotal, countCartItems } from '../models/cafeCart';
import { cafeCartStore } from '../store/cafeCartStore';

export default function useCafeCart() {
  const lines = useSyncExternalStore(cafeCartStore.subscribe, cafeCartStore.getSnapshot, cafeCartStore.getSnapshot);

  return useMemo(
    () => ({
      lines,
      itemCount: countCartItems(lines),
      total: calculateCartTotal(lines),
      /** How many of an item are in the cart (0 if none). */
      quantityOf: (menuItemId) => lines.find((line) => line.menuItemId === menuItemId)?.quantity ?? 0,
      addItem: cafeCartStore.addItem,
      changeQuantity: cafeCartStore.changeQuantity,
      removeItem: cafeCartStore.removeItem,
      clear: cafeCartStore.clear,
    }),
    [lines]
  );
}
