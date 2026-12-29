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
import cafeOrderApi from '../services/cafeOrderApi';
import { ACTIVE_STATUSES } from '../models/cafeOrder';

export default function useCafeOrderTrackingViewModel(orderId) {
  const [order, setOrder] = useState(null);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [reloadCount, setReloadCount] = useState(0);

  // Load the order, then keep asking for news while it is still active.
  useEffect(() => {
    let cancelled = false; // ignore answers that arrive after the screen was closed
    let timer = null;
    setIsLoading(true);

    const load = async () => {
      try {
        const loaded = await cafeOrderApi.getCustomerOrder(orderId);
        if (cancelled) return;
        setOrder(loaded);
        setLoadError('');
        if (ACTIVE_STATUSES.includes(loaded.status) || ['REFUND_REQUESTED','REFUND_PENDING','REFUND_PROCESSING'].includes(loaded.cardRefundStatus)) timer = setTimeout(load, TRACKING_POLL_MS);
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
  }, [orderId, reloadCount]);

  const reload = useCallback(() => setReloadCount((count) => count + 1), []);

  return {
    order,
    isLoading,
    loadError,
    reload,
  };
}
