/**
 * useCafeCheckoutViewModel.js  (ViewModel layer)
 * ------------------------------------------------------------------
 * All the LOGIC of the cart page (the step BEFORE paying):
 *   - pickup time from the Café pickup slots
 *   - payment-method context for the order request
 *   - a note for the kitchen
 *   - checking everything and handing it to the Review & pay page
 * The order is NOT placed here: that happens on the review page.
 * ------------------------------------------------------------------
 */
import { useMemo, useState } from 'react';
import { PAYMENT_METHODS } from '../../../../shared/models/cafe/cafeOrder.js';
import { getPickupSlots } from '../../../../shared/models/cafe/pickupSlots.js';
import { cafeCheckoutStore } from '../store/cafeCheckoutStore';
import useCafeCart from './useCafeCart';

export default function useCafeCheckoutViewModel() {
  const cart = useCafeCart();

  const [now, setNow] = useState(() => new Date());
  const [selectedPickup, setSelectedPickup] = useState(null); // ISO date the customer chose (null = the first slot)
  const [paymentMethod, setPaymentMethod] = useState(PAYMENT_METHODS.ONLINE);
  const [note, setNote] = useState('');
  const [error, setError] = useState('');

  const slots = useMemo(() => getPickupSlots(now), [now]);

  const pickupAt = selectedPickup ?? slots[0]?.iso ?? null;
  const canContinue = cart.lines.length > 0 && !!pickupAt;

  /** Re-reads the clock so the pickup list is up to date (used when the list is opened). */
  const refreshSlots = () => setNow(new Date());

  /**
   * Checks the choices and remembers them for the Review & pay page.
   * Returns true when the customer can go on, or false if something is
   * wrong (the message is then in `error`).
   */
  const prepareReview = () => {
    if (!canContinue) return false;
    setError('');
    cafeCheckoutStore.set({ pickupAt, paymentMethod, note });
    return true;
  };

  return {
    cart,
    slots,
    pickupAt,
    paymentMethod,
    note,
    error,
    canContinue,
    now,
    setPaymentMethod: (method) => {
      setPaymentMethod(method);
      setError('');
    },
    setNote,
    choosePickup: (iso) => {
      setSelectedPickup(iso);
      setError('');
    },
    refreshSlots,
    prepareReview,
  };
}
