/**
 * cafeCheckoutStore.js
 * ------------------------------------------------------------------
 * Remembers the choices made on the cart page (pickup time, payment
 * method and note) while the customer is on the Review & pay
 * page. Kept in memory; cleared once the order is placed.
 * ------------------------------------------------------------------
 */
let draft = null; // { pickupAt, paymentMethod, note } or null

export const cafeCheckoutStore = {
  get: () => draft,
  set: (newDraft) => {
    draft = newDraft;
  },
  clear: () => {
    draft = null;
  },
};
