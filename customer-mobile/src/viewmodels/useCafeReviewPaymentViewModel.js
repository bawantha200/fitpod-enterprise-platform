import { useMemo, useState } from 'react';
import { calculateCartTotal, countCartItems } from '../models/cafeCart';
import cafeOrderApi from '../services/cafeOrderApi';
import { cafeCartStore } from '../store/cafeCartStore';

export default function useCafeReviewPaymentViewModel(params) {
  const { pickupAt = null, paymentMethod = null, note = '' } = params ?? {};
  const [lines] = useState(() => cafeCartStore.getSnapshot());
  const total = useMemo(() => calculateCartTotal(lines), [lines]);
  const itemCount = useMemo(() => countCartItems(lines), [lines]);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState('');

  const canConfirm = lines.length > 0 && !!pickupAt && !!paymentMethod && !isSubmitting;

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
      });
      cafeCartStore.clear();
      return order;
    } catch (orderError) {
      setError(orderError.message || 'Could not place your order. Please try again.');
      return null;
    } finally {
      setIsSubmitting(false);
    }
  };

  return { lines, total, itemCount, pickupAt, paymentMethod, note,
    isSubmitting, error, canConfirm, confirmOrder };
}
