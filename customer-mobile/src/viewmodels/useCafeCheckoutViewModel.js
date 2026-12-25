/**
 * useCafeCheckoutViewModel.js  (ViewModel layer)
 * ------------------------------------------------------------------
 * All the LOGIC of the cart screen (the step before order review):
 *   - pickup time selected from the Café pickup slots
 *   - payment method retained as order context only
 *   - a note for the kitchen
 *   - checking everything and handing it to the review screen
 * The order is placed after the customer confirms it there.
 * ------------------------------------------------------------------
 */
import { useMemo, useState } from 'react';
import { PAYMENT_METHODS } from '../models/cafeOrder';
import { getPickupSlots } from '../models/cafePickupSlots';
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
   * Checks the choices. Returns what the review screen needs
   * ({ pickupAt, paymentMethod, note }), or null if something
   * is wrong (the message is then in `error`).
   */
  const prepareReview = () => {
    if (!canContinue) return null;
    setError('');
    return { pickupAt, paymentMethod, note };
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
