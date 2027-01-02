import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { eligibility, unchanged } from '../models/checkout';
import { pay, snapshot } from '../services/checkout';

import { startCard, checkCard } from '../services/bookingCard';
import { contactValid } from '../models/bookingCard';
import { paymentLabel } from '../../../../shared/models/paymentStatus.js';

export default function useCheckout(id) {
  const [card, setCard] = useState(false);
  const [phone, setPhone] = useState('');
  const polls = useRef(0);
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
    let next = await snapshot(id, controller.signal);
    const result = await checkCard(id, next, controller.signal);
    if (controller.signal.aborted) return;
    if (result === 'paid') {
      navigate(path + '/success', { replace: true });
      return;
    }
    if (result === 'pending') next = { state: 'pending' };
    setTick(performance.now());
    setData(next);
    setNotice(['failed', 'cancelled', 'expired'].includes(result)
      ? `Payment status: ${paymentLabel(result)}. Review your booking before retrying.` : '');
    setPhase('idle');
    operation.current = null;
  }, [id, navigate, path]);

  useEffect(() => {
    if (data.state !== 'pending' || phase !== 'idle' || polls.current >= 10) return;
    const timer = setTimeout(() => { polls.current++; refresh(); }, 4000);
    return () => clearTimeout(timer);
  }, [data, phase, refresh]);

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
    if (!review || operation.current || !(card ? data.state === 'hold' && performance.now() < data.deadline && contactValid(phone) : eligibility(data, performance.now()) === 'ready')) return;
    const controller = new AbortController();
    operation.current = controller;
    const { signal } = controller;
    setReview(false);
    setNotice('');
    setPhase('checking');
    let next = await snapshot(id, signal);
    if (signal.aborted) return;
    if (card && next.state === 'hold' && next.deadline > performance.now() &&
        next.amount === data.amount && data.start === next.start && data.end === next.end && data.pod === next.pod) {
      setPhase('gateway');
      try {
        await startCard(id, next.amount, phone);
        next = { state: 'pending' };
      } catch (error) {
        if (signal.aborted) return;
        const status = error.response?.status;
        setNotice([422,403].includes(status) ? 'Check your verified email and enter a valid checkout phone.'
          : status === 503 ? 'PayHere is currently unavailable.'
          : 'Checkout could not be verified. Check payment status before retrying.');
        next = await snapshot(id, signal);
        if (signal.aborted) return;
        if (await checkCard(id, next, signal) === 'pending') next = { state: 'pending' };
        if (signal.aborted) return;
      }
    } else if (!card && unchanged(data, next, performance.now())) {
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

  const state = card && data.state === 'hold' && data.deadline > tick ? 'ready' : eligibility(data, tick);
  return { card, setCard, phone, setPhone, phoneValid: contactValid(phone), data, state, phase, path, notice, refresh, confirm, review, setReview,
    left: Math.max(0, (data.deadline || 0) - tick) };
}
