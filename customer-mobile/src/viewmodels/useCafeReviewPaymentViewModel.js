/**
 * useCafeReviewPaymentViewModel.js  (ViewModel layer)
 * ------------------------------------------------------------------
 * All the LOGIC of the Review & Pay screen:
 *   - shows what is about to be paid for (a snapshot of the cart taken
 *     when the screen opens, so nothing changes under the customer)
 *   - pays with the chosen method and places the order
 *   - explains what went wrong, or that the payment was cancelled
 *   - DEVELOPMENT ONLY: choosing what the pretend card payment does
 * The order is created only when the payment worked.
 * ------------------------------------------------------------------
 */
import { useEffect, useMemo, useState } from 'react';
import { calculateCartTotal, countCartItems } from '../models/cafeCart';
import { PAYMENT_METHODS } from '../models/cafeOrder';
import cafeBookingService from '../services/cafeBookingService';
import cafeOrderService from '../services/cafeOrderService';
import cafePaymentService from '../services/cafePaymentService';
import cafeWalletService from '../services/cafeWalletService';
import { cafeCartStore } from '../store/cafeCartStore';

export default function useCafeReviewPaymentViewModel(params) {
  const { pickupAt = null, paymentMethod = null, note = '', bookingId = null } = params ?? {};

  const [lines] = useState(() => cafeCartStore.getSnapshot()); // what is being paid for
  const total = useMemo(() => calculateCartTotal(lines), [lines]);
  const itemCount = useMemo(() => countCartItems(lines), [lines]);

  const [walletBalance, setWalletBalance] = useState(null);
  const [booking, setBooking] = useState(null);
  const [isPaying, setIsPaying] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [simulatedOutcome, setSimulatedOutcomeState] = useState(() => cafePaymentService.getSimulatedOutcome());

  const isWallet = paymentMethod === PAYMENT_METHODS.WALLET;

  // The wallet balance (wallet only) and the linked booking (if any).
  useEffect(() => {
    let cancelled = false;
    if (isWallet) {
      cafeWalletService
        .getBalance()
        .then((balance) => {
          if (!cancelled) setWalletBalance(balance);
        })
        .catch(() => {});
    }
    if (bookingId) {
      cafeBookingService
        .getUpcomingBooking()
        .then((found) => {
          if (!cancelled && found?.id === bookingId) setBooking(found);
        })
        .catch(() => {});
    }
    return () => {
      cancelled = true;
    };
  }, [isWallet, bookingId]);

  const walletIsEnough = walletBalance !== null && walletBalance >= total;
  const isValidMethod = Object.values(PAYMENT_METHODS).includes(paymentMethod);
  const canPay = lines.length > 0 && !!pickupAt && isValidMethod && !isPaying && (!isWallet || walletIsEnough);

  /** DEVELOPMENT ONLY: what the next pretend card payment does. */
  const chooseSimulatedOutcome = (outcome) => {
    cafePaymentService.setSimulatedOutcome(outcome);
    setSimulatedOutcomeState(outcome);
  };

  /**
   * Pays and places the order. Returns the new order, or null if it did not work
   * (then `error` or `notice` explains why and the customer can try again).
   */
  const pay = async () => {
    if (!canPay) return null;
    setIsPaying(true);
    setError('');
    setNotice('');
    try {
      const order = await cafeOrderService.placeOrder({
        lines: lines.map((line) => ({ menuItemId: line.menuItemId, quantity: line.quantity })),
        pickupAt,
        paymentMethod,
        note,
        bookingId,
      });
      cafeCartStore.clear();
      return order;
    } catch (payError) {
      if (payError.code === 'PAYMENT_CANCELLED') setNotice(payError.message);
      else setError(payError.message || 'Could not complete your order. Please try again.');
      return null;
    } finally {
      setIsPaying(false);
    }
  };

  return {
    lines,
    total,
    itemCount,
    pickupAt,
    paymentMethod,
    note,
    booking,
    bookingId,
    walletBalance,
    walletIsEnough,
    isPaying,
    error,
    notice,
    canPay,
    simulatedOutcome,
    chooseSimulatedOutcome,
    pay,
  };
}
