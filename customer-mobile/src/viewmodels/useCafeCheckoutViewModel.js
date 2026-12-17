/**
 * useCafeCheckoutViewModel.js  (ViewModel layer)
 * ------------------------------------------------------------------
 * All the LOGIC of the cart screen (the step BEFORE paying):
 *   - pickup time (a slot, or the start of a linked pod booking)
 *   - payment method (FitPod wallet or PayHere card)
 *   - a note for the kitchen
 *   - checking everything and handing it to the Review & Pay screen
 * The order is NOT placed here: that happens on the review screen.
 * ------------------------------------------------------------------
 */
import { useEffect, useMemo, useState } from 'react';
import { PAYMENT_METHODS } from '../models/cafeOrder';
import { getPickupSlots } from '../models/cafePickupSlots';
import cafeBookingService from '../services/cafeBookingService';
import cafeWalletService from '../services/cafeWalletService';
import useCafeCart from './useCafeCart';

export default function useCafeCheckoutViewModel() {
  const cart = useCafeCart();

  const [now, setNow] = useState(() => new Date());
  const [selectedPickup, setSelectedPickup] = useState(null); // ISO date the customer chose (null = the first slot)
  const [paymentMethod, setPaymentMethod] = useState(PAYMENT_METHODS.ONLINE);
  const [usePreorder, setUsePreorder] = useState(false);
  const [note, setNote] = useState('');
  const [booking, setBooking] = useState(null);
  const [walletBalance, setWalletBalance] = useState(null);
  const [error, setError] = useState('');

  // The customer's next pod booking and wallet balance.
  useEffect(() => {
    let cancelled = false;
    cafeBookingService
      .getUpcomingBooking()
      .then((found) => {
        if (!cancelled) setBooking(found);
      })
      .catch(() => {
        /* no booking: the pre-order card simply stays hidden */
      });
    cafeWalletService
      .getBalance()
      .then((balance) => {
        if (!cancelled) setWalletBalance(balance);
      })
      .catch(() => {
        /* balance unknown: the wallet option stays unavailable */
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const slots = useMemo(() => getPickupSlots(now), [now]);

  // The pickup time that will be used: the booking's start, the chosen slot, or the first slot.
  const pickupAt = usePreorder && booking ? booking.startAt : selectedPickup ?? slots[0]?.iso ?? null;

  const walletIsEnough = walletBalance !== null && walletBalance >= cart.total;
  const canContinue = cart.lines.length > 0 && !!pickupAt;

  /** Re-reads the clock so the pickup list is up to date (used when the list is opened). */
  const refreshSlots = () => setNow(new Date());

  /**
   * Checks the choices. Returns what the Review & Pay screen needs
   * ({ pickupAt, paymentMethod, note }), or null if something
   * is wrong (the message is then in `error`).
   */
  const prepareReview = () => {
    if (!canContinue) return null;
    if (paymentMethod === PAYMENT_METHODS.WALLET && !walletIsEnough) {
      setError('Your wallet balance is too low for this order. Choose another way to pay.');
      return null;
    }
    setError('');
    // A linked Pod booking only supplies a pickup time; Café order persistence
    // has no approved booking association yet.
    return { pickupAt, paymentMethod, note };
  };

  return {
    cart,
    slots,
    pickupAt,
    booking,
    usePreorder,
    paymentMethod,
    walletBalance,
    walletIsEnough,
    note,
    error,
    canContinue,
    now,
    setUsePreorder: (value) => {
      setUsePreorder(value);
      setError('');
    },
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
