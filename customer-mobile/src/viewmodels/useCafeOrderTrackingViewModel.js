/**
 * useCafeOrderTrackingViewModel.js  (ViewModel layer)
 * ------------------------------------------------------------------
 * The LOGIC of the order tracking screen:
 *   - loads the order and keeps refreshing it while the cafe is still
 *     working on it (so the tracker moves by itself)
 *   - cancelling an order that has not been accepted yet
 * The screen only draws what this hook returns.
 * ------------------------------------------------------------------
 */
import { useCallback, useEffect, useState } from 'react';
import { TRACKING_POLL_MS } from '../constants/cafeConfig';
import { canCustomerCancel } from '../models/cafeOrder';
import cafeOrderService from '../services/cafeOrderService';

export default function useCafeOrderTrackingViewModel(orderId) {
  const [order, setOrder] = useState(null);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [isCancelling, setIsCancelling] = useState(false);
  const [cancelError, setCancelError] = useState('');

  // Load the order, then keep asking for news while it is still active.
  useEffect(() => {
    let cancelled = false; // ignore answers that arrive after the screen was closed
    let timer = null;

    const load = async () => {
      try {
        const loaded = await cafeOrderService.getOrder(orderId);
        if (cancelled) return;
        setOrder(loaded);
        setLoadError('');
        if (cafeOrderService.isActive(loaded)) timer = setTimeout(load, TRACKING_POLL_MS);
      } catch (error) {
        if (!cancelled) setLoadError(error.message || 'Could not load your order.');
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    };
    load();

    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [orderId]);

  /** Cancels the order. Returns true if it worked. */
  const cancelOrder = useCallback(async () => {
    setIsCancelling(true);
    setCancelError('');
    try {
      setOrder(await cafeOrderService.cancelOrder(orderId));
      return true;
    } catch (error) {
      setCancelError(error.message || 'Could not cancel the order.');
      return false;
    } finally {
      setIsCancelling(false);
    }
  }, [orderId]);

  return {
    order,
    isLoading,
    loadError,
    isCancelling,
    cancelError,
    canCancel: !!order && canCustomerCancel(order),
    cancelOrder,
  };
}
