/**
 * useCafeOrderLoader.js  (ViewModel layer)
 * ------------------------------------------------------------------
 * Loads ONE of the customer's orders once (used by the success page).
 *   const { order, isLoading, loadError } = useCafeOrderLoader(orderId);
 * ------------------------------------------------------------------
 */
import { useCallback, useEffect, useState } from 'react';
import cafeOrderApi from '../services/cafeCustomerOrderApi.js';

export default function useCafeOrderLoader(orderId) {
  const [reloadCount, setReloadCount] = useState(0);
  const requestKey = `${orderId}:${reloadCount}`;
  const [result, setResult] = useState({ key: null, order: null, error: '' });

  useEffect(() => {
    let cancelled = false; // ignore the answer if the page was closed meanwhile
    cafeOrderApi
      .getCustomerOrder(orderId)
      .then((loaded) => {
        if (!cancelled) setResult({ key: requestKey, order: loaded, error: '' });
      })
      .catch((error) => {
        if (!cancelled) setResult({ key: requestKey, order: null, error: error.message || 'Could not load your order.' });
      });
    return () => {
      cancelled = true;
    };
  }, [orderId, reloadCount, requestKey]);

  const reload = useCallback(() => setReloadCount((count) => count + 1), []);

  return {
    order: result.key === requestKey ? result.order : null,
    isLoading: result.key !== requestKey,
    loadError: result.key === requestKey ? result.error : '',
    reload,
  };
}
