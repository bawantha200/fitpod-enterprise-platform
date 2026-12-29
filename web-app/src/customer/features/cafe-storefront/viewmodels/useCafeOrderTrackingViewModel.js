/**
 * useCafeOrderTrackingViewModel.js  (ViewModel layer)
 * ------------------------------------------------------------------
 * The LOGIC of the order tracking page:
 *   - loads the order and keeps refreshing it while the cafe is still
 *     working on it (so the tracker moves when the staff update it)
 * The page only draws what this hook returns.
 * ------------------------------------------------------------------
 */
import { useCallback, useEffect, useState } from 'react';
import cafeOrderApi from '../services/cafeCustomerOrderApi.js';
import { TRACKING_POLL_MS } from '../constants/cafeCustomerConfig';
import { isActiveOrder } from '../models/customerOrder';

export default function useCafeOrderTrackingViewModel(orderId) {
  const [order, setOrder] = useState(null);
  const [loadError, setLoadError] = useState('');
  const [reloadCount, setReloadCount] = useState(0);
  const [loadedKey, setLoadedKey] = useState(null);
  const requestKey = `${orderId}:${reloadCount}`;

  // Load the order, then keep asking for news while it is still active.
  useEffect(() => {
    let cancelled = false; // ignore answers that arrive after the page was closed
    let timer = null;
    const load = async () => {
      try {
        const loaded = await cafeOrderApi.getCustomerOrder(orderId);
        if (cancelled) return;
        setOrder(loaded);
        setLoadError('');
        setLoadedKey(requestKey);
        if (isActiveOrder(loaded) || ['REFUND_REQUESTED','REFUND_PENDING','REFUND_PROCESSING'].includes(loaded.cardRefundStatus)) timer = setTimeout(load, TRACKING_POLL_MS);
      } catch (error) {
        if (!cancelled) { setLoadError(error.message || 'Could not load your order.'); setLoadedKey(requestKey); }
      }
    };
    load();

    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [orderId, reloadCount, requestKey]);

  const reload = useCallback(() => setReloadCount((count) => count + 1), []);

  return {
    order,
    isLoading: loadedKey !== requestKey,
    loadError,
    reload,
  };
}
