import { useEffect, useRef, useState } from 'react';
import api from '../../../../shared/services/api/apiClient';

const messages = {
  ACTIVE: 'Active booking pass', NOT_YET: 'Access not available yet',
  PAYMENT_PENDING: 'Payment pending', CANCELLED: 'Booking cancelled',
  EXPIRED: 'Booking expired', ACCESS_DENIED: 'Access denied',
  ACCESS_FAILED: 'Unable to verify access. Refresh before retrying.',
  INVALID_PASS: 'Invalid passcode', WRONG_POD: 'Pod mismatch',
  ALREADY_UNLOCKED: 'Already unlocked', ACCESS_GRANTED: 'Access granted',
};
export const message = reason => messages[reason] || 'Access denied';
export const stamp = ms => new Date(ms).toLocaleString('en-GB', {
  timeZone: 'Asia/Colombo', day: '2-digit', month: 'short', year: 'numeric',
  hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false,
});
function duration(ms) {
  const seconds = Math.max(0, Math.ceil(ms / 1000));
  return [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60]
    .map(n => String(n).padStart(2, '0')).join(':');
}

export function useDemoPass(id) {
  const path = '/bookings/' + encodeURIComponent(id) + '/access';
  const [pass, setPass] = useState(null);
  const [clock, tick] = useState(0);
  const [history, setHistory] = useState(null);
  const [result, setResult] = useState(null);
  const [busy, setBusy] = useState(false);
  const [revision, refresh] = useState(0);
  const guard = useRef(false);
  const retry = () => refresh(n => n + 1);

  useEffect(() => {
    const timer = setInterval(() => tick(Date.now()), 200);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    const options = { signal: controller.signal, timeout: 10000 };
    let timer;
    async function read() {
      const sent = Date.now();
      try {
        const data = (await api.get(path, options)).data.data;
        if (controller.signal.aborted || guard.current) return;
        if (!data?.demo || data.bookingId !== id || !Number.isFinite(data.now)) throw new Error();
        tick(Date.now());
        setPass({ ...data, offset: data.now - sent });
        const delay = data.state === 'NOT_YET' ? Math.min(15000, data.start - data.now) : 4000;
        if (['ACTIVE','NOT_YET','PAYMENT_PENDING'].includes(data.state))
          timer = setTimeout(read, Math.max(500, delay));
      } catch (e) {
        if (!controller.signal.aborted && !guard.current)
          setPass({ state: e.response?.status === 403 ? 'ACCESS_DENIED' : 'ACCESS_FAILED' });
      }
    }
    read();
    api.get(path + '/history', options).then(({ data }) => {
      if (!controller.signal.aborted) setHistory(data.data.filter(row => row.demo && row.bookingId === id));
    }).catch(() => { if (!controller.signal.aborted) setHistory(false); });
    return () => { controller.abort(); clearTimeout(timer); };
  }, [id, path, revision]);

  const now = clock + pass?.offset;
  const state = pass?.state === 'ACTIVE' && now >= pass.end ? 'EXPIRED' : pass?.state;
  const active = state === 'ACTIVE' && now >= pass.start && now < pass.end && /^\d{6}$/.test(pass.passcode);
  const remaining = pass?.until - now;
  const phase = busy ? 'VERIFYING' : active && remaining > 0
    ? remaining < 700 ? 'RELOCKING' : result?.animateUntil > clock ? 'UNLOCKING' : 'UNLOCKED'
    : 'LOCKED';
  // Ineligible customers can ask for a decision, but never submit a credential.
  const enabled = Boolean(pass?.podId) && phase === 'LOCKED' && (state !== 'ACTIVE' || active);
  async function request() {
    if (guard.current || !enabled || (active && Date.now() + pass.offset >= pass.end)) return;
    guard.current = true;
    setBusy(true);
    setResult(null);
    const sent = Date.now();
    try {
      const { data } = (await api.post(path, { podId: pass.podId, passcode: active ? pass.passcode : undefined }, { timeout: 10000 })).data;
      if (!['ACCESS_GRANTED', 'ACCESS_DENIED'].includes(data.result)) throw new Error();
      setResult({ ...data, animateUntil: Date.now() + 650 });
      setPass({ ...pass, until: data.until, offset: data.now - sent });
    } catch (e) {
      setPass({ state: e.response?.status === 403 ? 'ACCESS_DENIED' : 'ACCESS_FAILED' });
      return;
    } finally {
      guard.current = false;
      setBusy(false);
    }
    retry();
  }
  const countdown = state === 'NOT_YET' ? 'Available in ' + duration(pass.start - now)
    : active ? duration(pass.end - now) + ' remaining' : '';
  return { pass, state, countdown, active, phase, history, request, retry,
    enabled, outcome: result?.result === 'ACCESS_DENIED'
      ? 'Access denied · ' + message(result.reason)
      : active && remaining > 0 ? 'Access granted' : '' };
}
