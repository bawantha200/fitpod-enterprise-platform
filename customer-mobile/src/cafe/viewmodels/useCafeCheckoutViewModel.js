/**
 * useCafeCheckoutViewModel.js  (ViewModel layer)
 * ------------------------------------------------------------------
 * All the LOGIC of the cart / checkout screen:
 *   - pickup time (a slot, or the start of a linked pod booking)
 *   - payment method (wallet, PayHere card, or cash at the counter)
 *   - a note for the kitchen
 *   - placing the order
 * The screen only draws what this hook returns.
 * ------------------------------------------------------------------
 */
import { useEffect, useMemo, useState } from 'react';
import { PAYMENT_METHODS } from '../models/cafeOrder';
import { getPickupSlots } from '../models/pickupSlots';
import cafeBookingService from '../services/cafeBookingService';
import cafeOrderService from '../services/cafeOrderService';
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
  const [isPlacing, setIsPlacing] = useState(false);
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
  const canPlaceOrder = cart.lines.length > 0 && !!pickupAt && !isPlacing;

  const choosePickup = (iso) => {
    setSelectedPickup(iso);
    setError('');
  };

  /** Re-reads the clock so the pickup list is up to date (used when the list is opened). */
  const refreshSlots = () => setNow(new Date());

  /**
   * Places the order. Returns the new order, or null if something was wrong
   * (the message is then in `error`).
   */
  const placeOrder = async () => {
    if (!canPlaceOrder) return null;
    setIsPlacing(true);
    setError('');
    try {
      const order = await cafeOrderService.placeOrder({
        lines: cart.lines.map((line) => ({ menuItemId: line.menuItemId, quantity: line.quantity })),
        pickupAt,
        paymentMethod,
        note,
        bookingId: usePreorder && booking ? booking.id : null,
      });
      cart.clear();
      return order;
    } catch (placeError) {
      setError(placeError.message || 'Could not place your order. Please try again.');
      setNow(new Date()); // in case the pickup time was the problem
      return null;
    } finally {
      setIsPlacing(false);
    }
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
    isPlacing,
    error,
    canPlaceOrder,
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
    choosePickup,
    refreshSlots,
    placeOrder,
  };
}
