import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { eligibility, unchanged } from '../models/checkout';
import { pay, snapshot } from '../services/checkout';

export default function useCheckout(id) {
  const navigate = useNavigate();
  const [data, setData] = useState({ state: 'loading' });
  const [phase, setPhase] = useState('loading');
  const [notice, setNotice] = useState('');
  const [tick, setTick] = useState(0);
  const [review, setReview] = useState(false);
  const operation = useRef(null);
  const path = '/customer/bookings/' + id;

  const refresh = useCallback(async () => {
    if (operation.current) return;
    const controller = new AbortController();
    operation.current = controller;
    setReview(false);
    setPhase('loading');
    const next = await snapshot(id, controller.signal);
    if (controller.signal.aborted) return;
    setTick(performance.now());
    setData(next);
    setNotice('');
    setPhase('idle');
    operation.current = null;
  }, [id]);

  useEffect(() => {
    const start = window.setTimeout(refresh, 0);
    const resume = () => { if (!document.hidden) refresh(); };
    const restore = event => { if (event.persisted) resume(); };
    document.addEventListener('visibilitychange', resume);
    window.addEventListener('pageshow', restore);
    return () => {
      clearTimeout(start);
      document.removeEventListener('visibilitychange', resume);
      window.removeEventListener('pageshow', restore);
      operation.current?.abort();
      operation.current = null;
    };
  }, [refresh]);

  useEffect(() => {
    if (!data.deadline) return;
    const interval = setInterval(() => {
      const now = performance.now();
      setTick(now);
      if (now >= data.deadline) clearInterval(interval);
    }, 500);
    return () => clearInterval(interval);
  }, [data.deadline]);

  async function confirm() {
    if (!review || operation.current || eligibility(data, performance.now()) !== 'ready') return;
    const controller = new AbortController();
    operation.current = controller;
    const { signal } = controller;
    setReview(false);
    setNotice('');
    setPhase('checking');
    let next = await snapshot(id, signal);
    if (signal.aborted) return;
    if (unchanged(data, next, performance.now())) {
      setPhase('paying');
      let interrupted = false;
      try { await pay(id); } catch { interrupted = true; }
      if (signal.aborted) return;
      setPhase('reconciling');
      next = await snapshot(id, signal);
      if (signal.aborted) return;
      if (next.state !== 'paid') {
        setNotice(interrupted
          ? 'Payment could not be verified. Check the latest status before trying again.'
          : 'Waiting for confirmation. Check the booking again before retrying.');
        // A still-open hold may be racing settlement. Require an explicit fresh
        // status check and a new review before another POST.
        if (next.state === 'hold' && eligibility(next, performance.now()) === 'ready') {
          next = { state: 'pending' };
        }
      }
    } else if (next.state === 'hold') {
      setNotice('The reservation or Wallet changed. Review the latest details before paying.');
    }
    if (next.state === 'paid') {
      navigate(path + '/success', { replace: true });
      return;
    }
    setTick(performance.now());
    setData(next);
    setPhase('idle');
    operation.current = null;
  }

  const state = eligibility(data, tick);
  return { data, state, phase, path, notice, refresh, confirm, review, setReview,
    left: Math.max(0, (data.deadline || 0) - tick) };
}
