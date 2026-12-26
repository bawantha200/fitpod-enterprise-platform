import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import adapter from '../services/cafePaymentAdapter';
import { orderIdValid, paymentPath, unchangedOrder } from '../models/cafeCheckout';

export default function useCafePayment(id, screen) {
  const navigate = useNavigate();
  const checkout = screen === 'checkout';
  const [data, setData] = useState({ state: adapter.available ? 'loading' : 'disabled' });
  const [phase, setPhase] = useState('');
  const [notice, setNotice] = useState('');
  const [review, setReview] = useState(false);
  const operation = useRef(null);
  const storageKey = 'fitpod.cafe.intent.' + id;

  const check = useCallback(async previous => {
    if (operation.current || !adapter.available) return;
    if (!orderIdValid(id)) { setData({ state: 'denied' }); return; }
    const controller = new AbortController();
    const { signal } = controller;
    operation.current = controller;
    setReview(false);
    setNotice('');
    setPhase(previous ? 'Checking order and Wallet…' : 'Checking payment status…');
    try {
      // Persist only the random intent UUID. Storage failure blocks submission.
      let key = sessionStorage.getItem(storageKey);
      if (key !== null && !orderIdValid(key)) { setData({ state: 'unresolved' }); return; }
      let next = await adapter.snapshot(id, signal, key, checkout);
      if (signal.aborted) return;
      const canSubmit = previous && !key && unchangedOrder(previous, next);
      if (canSubmit) {
        key = crypto.randomUUID();
        sessionStorage.setItem(storageKey, key);
        setPhase('Processing Wallet payment…');
        try { await adapter.submit(next, key, signal); }
        catch { /* An interrupted submission may still settle. Read before deciding. */ }
        if (signal.aborted) return;
        setPhase('Verifying payment…');
        next = await adapter.snapshot(id, signal, key, checkout);
        if (signal.aborted) return;
      } else if (previous && next.state === 'ready') {
        setNotice('Review the latest order and Wallet details before paying.');
      }
      if (key && !['unavailable', 'unresolved', 'denied'].includes(next.state)) {
        sessionStorage.removeItem(storageKey);
        if (canSubmit && next.state === 'ready') setNotice('Payment did not settle. Review before trying again.');
      }
      if (key && next.state === 'unavailable') next = { state: 'unresolved' };
      setData(next);
      if (canSubmit && next.paymentId) navigate(paymentPath(id) + '/confirmation', { replace: true });
    } catch {
      if (!signal.aborted) setData({ state: 'unavailable' });
    } finally {
      if (!signal.aborted) {
        operation.current = null;
        setPhase('');
      }
    }
  }, [id, checkout, navigate, storageKey]);

  useEffect(() => {
    if (!adapter.available) return;
    const start = setTimeout(() => check(), 0);
    const resume = () => { if (!document.hidden) check(); };
    const restore = event => { if (event.persisted) resume(); };
    window.addEventListener('pageshow', restore);
    document.addEventListener('visibilitychange', resume);
    return () => {
      clearTimeout(start);
      window.removeEventListener('pageshow', restore);
      document.removeEventListener('visibilitychange', resume);
      operation.current?.abort();
      operation.current = null;
    };
  }, [check]);

  return { data, phase, notice, review, setReview, refresh: () => check(),
    confirm: () => { if (review && data.state === 'ready') check(data); } };
}
