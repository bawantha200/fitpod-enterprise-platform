import { useCallback, useEffect, useRef, useState } from 'react';
import auth from '../../../../shared/services/auth/authService';
import { validId } from '../../bookings/models/booking';
import { checkoutForm, recovery, validAmount, validOrder, verifyOrder } from '../models/topup';
import { createWalletTopup, getWalletTopup } from '../services/walletService';

const wait = ms => new Promise(resolve => window.setTimeout(resolve, ms));
const checking = { type: 'pending', text: 'Checking your top-up with FitPod…' };
const unresolved = {
  type: 'info',
  text: 'Top-up unresolved. Check your Wallet activity and payment provider before starting another top-up.',
};

function clearRedirect() {
  const url = new URL(window.location.href);
  if (!url.searchParams.has('payment')) return;
  url.searchParams.delete('payment');
  url.searchParams.delete('order_id');
  window.history.replaceState(window.history.state, '', url);
}

function launch({ destination, fields }) {
  const form = document.createElement('form');
  form.method = 'post';
  form.action = destination;
  for (const [name, value] of Object.entries(fields)) {
    const input = document.createElement('input');
    input.type = 'hidden';
    input.name = name;
    input.value = String(value ?? '');
    form.appendChild(input);
  }
  document.body.appendChild(form);
  try { form.submit(); } finally { window.setTimeout(() => form.remove(), 1000); }
}

export default function useTopup(loadWallet) {
  const owner = auth.getCurrentUser()?.id;
  const key = owner && 'fitpod.wallet.pending.' + owner;
  const [amountText, setAmount] = useState('2000');
  const [custom, setCustom] = useState(false);
  const [isReviewing, setIsReviewing] = useState(false);
  const [notice, setNotice] = useState(null);
  const [receipt, setReceipt] = useState(null);
  const [pending, setPending] = useState(() => {
    try { return recovery(key && localStorage.getItem(key), window.location.search); }
    catch { return 'unknown'; }
  });
  const [isSubmitting, setSubmitting] = useState(false);
  const busy = useRef(false);
  const active = useRef(null);
  const alive = useRef(false);
  const launchTimer = useRef(null);

  const check = useCallback(async id => {
    window.clearTimeout(launchTimer.current);
    active.current?.abort();
    const controller = new AbortController();
    active.current = controller;
    setPending(id);
    setIsReviewing(false);
    setReceipt(null);
    if (!validOrder(id)) {
      let attempt;
      try { attempt = key && localStorage.getItem(key); } catch { /* Storage unavailable. */ }
      if (attempt?.startsWith('creating:')) {
        try {
          const res = await getWalletTopup(attempt.split(':')[1], controller.signal, 8000);
          const recovered = res.data?.data?.orderId;
          if (controller.signal.aborted) return;
          if (validOrder(recovered) && localStorage.getItem(key) === attempt) {
            localStorage.setItem(key, recovered);
            id = recovered;
            setPending(id);
          }
         } catch (error) {
          if (controller.signal.aborted) return;
          const [, request, amount] = attempt.split(':');
          if (error.response?.status === 404 && error.response.data?.message === 'Top-up not found.'
            && /^[a-f0-9-]{36}$/i.test(request) && validAmount(amount)) {
            active.current = null;
            setNotice({ ...unresolved, retry: { request, amount, attempt } });
            return;
          }
        }
      }
    }
    if (!validOrder(id)) {
      active.current = null;
      setNotice(unresolved);
      return;
    }
    // Persist an order recovered from a return URL even if the tab lost its prior state.
    try {
      if (key && !localStorage.getItem(key)) localStorage.setItem(key, id);
    } catch { /* Keep the URL until verification finishes. */ }
    setNotice(checking);
    const result = await verifyOrder(id, getWalletTopup, controller.signal, wait);
    if (controller.signal.aborted || key !== (auth.getCurrentUser()?.id && 'fitpod.wallet.pending.' + auth.getCurrentUser().id)) return;
    active.current = null;
    if (!result) {
      setNotice(unresolved);
      return;
    }
    try {
      const saved = key && localStorage.getItem(key);
      if (saved === id) localStorage.removeItem(key);
    } catch { /* The next visit can safely repeat the status read. */ }
    clearRedirect();
    setPending(null);
    if (result.status === 'paid') {
      setReceipt(result);
      setNotice(null);
    } else {
      setNotice({ type: 'error', orderId: id, text: result.status === 'cancelled'
        ? 'FitPod confirmed cancellation of this top-up.'
        : result.status === 'expired' ? 'FitPod confirmed that this top-up expired.'
          : 'FitPod reports that this top-up failed.' });
    }
    loadWallet();
  }, [key, loadWallet]);

  useEffect(() => {
    alive.current = true;
    function resume() {
      window.clearTimeout(launchTimer.current);
      busy.current = false;
      setSubmitting(false);
      let id;
      try { id = recovery(key && localStorage.getItem(key), window.location.search); }
      catch { id = 'unknown'; }
      if (id) check(id);
      else setPending(null);
    }
    const start = window.setTimeout(resume, 0);
    const sync = event => {
      if (event.key !== key || busy.current) return;
      if (event.newValue) resume();
      else if (!active.current || active.current.signal.aborted) {
        setPending(null);
        setNotice(null);
        loadWallet();
      }
    };
    window.addEventListener('storage', sync);
    const restore = event => { if (event.persisted) resume(); };
    window.addEventListener('pageshow', restore);
    return () => {
      alive.current = false;
      window.clearTimeout(launchTimer.current);
      active.current?.abort();
      window.removeEventListener('storage', sync);
      window.clearTimeout(start);
      window.removeEventListener('pageshow', restore);
    };
  }, [check, key, loadWallet]);

  async function startPayHereCheckout(retry = null) {
    const value = retry?.amount ?? amountText;
    if (busy.current || (retry ? notice?.retry !== retry : pending || !isReviewing) || !validAmount(value)) return;
    busy.current = true;
    setSubmitting(true);
    setIsReviewing(false);
    setReceipt(null);
    setNotice({ type: 'pending', text: 'Connecting to PayHere…' });
    let reserved = false;
    let requestKey;
    let id;
    try {
      if (!key || auth.getCurrentUser()?.id !== owner) throw new Error();
      requestKey = retry?.request ?? crypto.randomUUID();
      const reserve = () => {
        if (!alive.current || auth.getCurrentUser()?.id !== owner) throw new Error();
        const saved = localStorage.getItem(key);
        if (retry && !saved) throw new Error();
        if (saved && saved !== retry?.attempt) return saved;
        localStorage.setItem(key, 'creating:' + requestKey + ':' + value);
        reserved = true;
        return null;
      };
      const existing = navigator.locks ? await navigator.locks.request(key, reserve) : reserve();
      if (existing) {
        check(validOrder(existing) ? existing : 'unknown');
        return;
      }
      const response = await createWalletTopup({ amount: Number(value), platform: 'web', requestKey });
      const order = response.data?.success === true && response.data.data;
      if (!validOrder(order?.orderId)) throw new Error();
      id = order.orderId;
      localStorage.setItem(key, id);
      if (!alive.current || auth.getCurrentUser()?.id !== owner) return;
      setPending(id);
      if (order.replayed) { check(id); return; }
      const form = checkoutForm(order, value, window.location.origin);
      if (!form) throw new Error();
      const bookingId = new URLSearchParams(window.location.search).get('bookingId');
      const cafe = new URLSearchParams(window.location.search).get('checkout') === 'cafe';
      if (validId(bookingId) || cafe) {
        for (const field of ['return_url', 'cancel_url']) {
          const url = new URL(form.fields[field]);
          if (validId(bookingId)) url.searchParams.set('bookingId', bookingId);
          else url.searchParams.set('checkout', 'cafe');
          form.fields[field] = url.href;
        }
      }
      launch(form);
      // A blocked form navigation must never trigger another checkout.
      launchTimer.current = window.setTimeout(() => setNotice(unresolved), 2500);
    } catch (error) {
      if (!id && error.response?.data?.code === 'WALLET_INACTIVE') {
        if (localStorage.getItem(key) === 'creating:' + requestKey + ':' + value) localStorage.removeItem(key);
        setIsReviewing(false);
        setNotice({ type: 'error', text: 'Wallet inactive. New top-ups are unavailable.' });
        void loadWallet();
      } else if (!reserved) {
        setNotice({ type: 'error', text: 'Sign in again and allow browser storage to start a top-up.' });
      } else if (!id && [400, 401, 403, 503].includes(error.response?.status)
        && error.response?.data?.success === false) {
        if (localStorage.getItem(key) === 'creating:' + requestKey + ':' + value) localStorage.removeItem(key);
        setNotice({ type: 'error', text: 'Checkout is unavailable. Refresh your Wallet before trying again.' });
      } else {
        setPending(id || 'unknown');
        setNotice(unresolved);
      }
    } finally {
      busy.current = false;
      setSubmitting(false);
    }
  }

  return {
    amountText, custom, isReviewing, setIsReviewing, isSubmitting, pending, notice, receipt,
    checkAgain: () => check(pending), retryAttempt: () => startPayHereCheckout(notice.retry), startPayHereCheckout: () => startPayHereCheckout(),
    selectPreset(value) { setCustom(value === null); setAmount(value === null ? '' : String(value)); },
    handleAmountChange(event) { setCustom(true); setAmount(event.target.value); },
    openPaymentReview() {
      if (pending || busy.current || !validAmount(amountText)) return;
      setReceipt(null);
      setNotice(null);
      setIsReviewing(true);
    },
  };
}
