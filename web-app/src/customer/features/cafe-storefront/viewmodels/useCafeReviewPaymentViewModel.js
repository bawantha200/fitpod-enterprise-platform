/**
 * useCafeReviewPaymentViewModel.js  (ViewModel layer)
 * ------------------------------------------------------------------
 * Snapshots the cart and checkout choices, creates a Module 04 order,
 * and reports API errors. Payment method is context only.
 * ------------------------------------------------------------------
 */
import { useMemo, useState } from 'react';
import { PAYMENT_METHODS } from '../../../../shared/models/cafe/cafeOrder.js';
import cafeOrderApi from '../services/cafeCustomerOrderApi.js';
import { calculateCartTotal, countCartItems } from '../models/cafeCart';
import { cafeCartStore } from '../store/cafeCartStore';
import { cafeCheckoutStore } from '../store/cafeCheckoutStore';

export default function useCafeReviewPaymentViewModel() {
  const [draft] = useState(() => cafeCheckoutStore.get()); // the choices from the cart page
  const { pickupAt = null, paymentMethod = null, note = '' } = draft ?? {};

  const [lines] = useState(() => cafeCartStore.getSnapshot()); // what is being paid for
  const total = useMemo(() => calculateCartTotal(lines), [lines]);
  const itemCount = useMemo(() => countCartItems(lines), [lines]);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [promoCode, setPromoCode] = useState('');

  const isValidMethod = Object.values(PAYMENT_METHODS).includes(paymentMethod);
  const canConfirm = lines.length > 0 && !!pickupAt && isValidMethod && !isSubmitting;

  /**
   * Creates a pending order and passes the selected payment method as context.
   */
  const confirmOrder = async () => {
    if (!canConfirm) return null;
    setIsSubmitting(true);
    setError('');
    try {
      const order = await cafeOrderApi.createCustomerOrder({
        items: lines.map((line) => ({ menuItemId: line.menuItemId, quantity: line.quantity })),
        pickupAt,
        paymentMethod,
        note,
        promoCode: promoCode.trim(),
      });
      cafeCartStore.clear();
      cafeCheckoutStore.clear();
      return order;
    } catch (orderError) {
      setError(orderError.message || 'Could not place your order. Please try again.');
      return null;
    } finally {
      setIsSubmitting(false);
    }
  };

  return {
    hasDraft: draft !== null,
    lines,
    total,
    itemCount,
    pickupAt,
    paymentMethod,
    promoCode,
    setPromoCode: (value) => {
      setPromoCode(value);
      setError('');
    },
    note,
    isSubmitting,
    error,
    canConfirm,
    confirmOrder,
  };
}
