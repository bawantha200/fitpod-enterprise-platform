/**
 * cafeCartStore.js
 * ------------------------------------------------------------------
 * The customer's cart, kept in memory so EVERY cafe screen (menu,
 * item details, cart) sees the same cart. It is a tiny store that
 * React can subscribe to (see useCafeCart.js), so we do not have to
 * wrap the app in a provider and App.js stays untouched.
 *
 * The cart is lost when the app is closed. (Saving it on the phone
 * with AsyncStorage can be added later.)
 * ------------------------------------------------------------------
 */
import { addToLines, changeLineQuantity, removeLine } from '../models/cafeCart';

let lines = []; // the cart; replaced (never edited) on every change
const listeners = new Set();

/** Replaces the cart and tells every subscriber, but only if it really changed. */
function update(newLines) {
  if (newLines === lines) return;
  lines = newLines;
  listeners.forEach((listener) => listener());
}

export const cafeCartStore = {
  getSnapshot: () => lines,

  subscribe: (listener) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },

  addItem: (item, quantity = 1) => update(addToLines(lines, item, quantity)),
  /** +1 or -1. Going below 1 removes the line. */
  changeQuantity: (menuItemId, change) => update(changeLineQuantity(lines, menuItemId, change)),
  removeItem: (menuItemId) => update(removeLine(lines, menuItemId)),
  clear: () => update(lines.length === 0 ? lines : []),
};
