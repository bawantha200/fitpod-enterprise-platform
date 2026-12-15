/**
 * useCafeItemDetailsViewModel.js  (ViewModel layer)
 * ------------------------------------------------------------------
 * The LOGIC of the item details screen: how many to order, the price
 * for that many, and putting them in the cart.
 * ------------------------------------------------------------------
 */
import { useState } from 'react';
import { MAX_QUANTITY_PER_ITEM } from '../models/cafeCart';
import useCafeCart from './useCafeCart';

export default function useCafeItemDetailsViewModel(item) {
  const [quantity, setQuantity] = useState(1);
  const cart = useCafeCart();

  const increase = () => setQuantity((current) => Math.min(current + 1, MAX_QUANTITY_PER_ITEM));
  const decrease = () => setQuantity((current) => Math.max(current - 1, 1));

  /** Puts the chosen quantity in the cart. Returns true if it was added. */
  const addToCart = () => {
    if (!item.isAvailable) return false;
    cart.addItem(item, quantity);
    return true;
  };

  return {
    quantity,
    increase,
    decrease,
    maxQuantity: MAX_QUANTITY_PER_ITEM,
    lineTotal: item.price * quantity,
    quantityAlreadyInCart: cart.quantityOf(item.id),
    addToCart,
  };
}
