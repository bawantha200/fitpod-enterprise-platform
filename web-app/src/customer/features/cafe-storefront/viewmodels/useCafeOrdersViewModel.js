/**
 * useCafeOrdersViewModel.js  (ViewModel layer)
 * ------------------------------------------------------------------
 * The LOGIC of the "My orders" page: loads the customer's orders,
 * splits them into "in progress" and "past", and keeps refreshing while
 * the cafe is still working on any of them.
 * ------------------------------------------------------------------
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import cafeOrderApi from '../services/cafeCustomerOrderApi.js';
import { TRACKING_POLL_MS } from '../constants/cafeCustomerConfig';
import { isActiveOrder } from '../models/customerOrder';

export default function useCafeOrdersViewModel() {
  const [orders, setOrders] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [reloadCount, setReloadCount] = useState(0);

  useEffect(() => {
    let cancelled = false; // ignore answers that arrive after the page was closed
    let timer = null;

    const load = async () => {
      try {
        const loaded = await cafeOrderApi.getCustomerOrders();
        if (cancelled) return;
        setOrders(loaded);
        setLoadError('');
        if (loaded.some(order => isActiveOrder(order) || ['REFUND_REQUESTED','REFUND_PENDING','REFUND_PROCESSING'].includes(order.cardRefundStatus))) timer = setTimeout(load, TRACKING_POLL_MS);
      } catch (error) {
        if (!cancelled) setLoadError(error.message || 'Could not load your orders.');
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    };
    load();

    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [reloadCount]);

  // Used by the "Try again" button.
  const reload = useCallback(() => {
    setIsLoading(true);
    setReloadCount((count) => count + 1);
  }, []);

  const active = useMemo(() => orders.filter(isActiveOrder), [orders]);
  const past = useMemo(() => orders.filter((order) => !isActiveOrder(order)), [orders]);

  return { active, past, isLoading, loadError, hasOrders: orders.length > 0, reload };
}
