import { createContext, useContext, useState } from 'react';
import { changeCartQuantity } from '../models/cart.js';

export const CafeCartContext = createContext(null);

export function useCafeCartState() {
  const [lines, setLines] = useState([]);
  const changeQuantity = (item, delta) => setLines((current) => changeCartQuantity(current, item, delta));
  return {
    lines,
    changeQuantity,
    quantityOf: (id) => lines.find(({ item }) => item.id === id)?.quantity ?? 0,
    addItem: (item, quantity) => { if (quantity > 0) changeQuantity(item, quantity); },
    itemCount: lines.reduce((total, line) => total + line.quantity, 0),
    subtotal: lines.reduce((total, { item, quantity }) => total + item.price * quantity, 0),
  };
}

export default function useCafeCart() {
  const cart = useContext(CafeCartContext);
  if (!cart) throw new Error('useCafeCart must be used inside the Customer Café ordering route.');
  return cart;
}
