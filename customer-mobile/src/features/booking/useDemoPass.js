import { useEffect, useRef, useState } from 'react';
import api from '../../services/api/apiClient';

const messages = {
  PREPARING: 'Preparing access', REVOKED: 'Access revoked',
  TEMPORARY_FAILURE: 'Access temporarily unavailable. Checking again shortly.',
  REVIEW_REQUIRED: 'Access requires review. Please contact FitPod support.',
  REFRESH: 'Refresh to check access again.',
  ACTIVE: 'Access ready', NOT_YET: 'Access not available yet',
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

export function useDemoPass(id, { includeHistory = true } = {}) {
  const path = '/bookings/' + encodeURIComponent(id) + '/access';
  const [pass, setPass] = useState(null);
  const [clock, tick] = useState(0);
  const [history, setHistory] = useState(null);
  const [result, setResult] = useState(null);
  const [busy, setBusy] = useState(false);
  const [revision, refresh] = useState(0);
  const session = useRef(null);

  useEffect(() => {
    const controller = new AbortController();
    const options = { signal: controller.signal, timeout: 10000 };
    let poll, expiry, generation = 0, reads = 0;
    const current = n => !controller.signal.aborted && n === generation;
    function clear(state) {
      generation++;
      clearTimeout(expiry);
      clearTimeout(poll);
      setResult(null);
      setPass(state ? { state } : null);
      setBusy(false);
    }
    async function read(reveal = false, unlock = false) {
      clearTimeout(poll);
      const n = ++generation;
      const sent = Date.now();
      if (unlock || reveal) setBusy(true);
      try {
        const data = (await api.get(path + (reveal || unlock ? '' : '/status'), options)).data.data;
        if (!current(n)) return;
        if (data?.demo !== true || !['MOCK','DEMO'].includes(data.provider) ||
            data.bookingId !== id || !Number.isFinite(data.now) ||
            !Object.hasOwn(messages, data.state)) throw Error();
        if (!reveal && !unlock && data.passcode != null) throw Error();
        const { state, provider, podId, podName, podNumber, start, end, now, until } = data;
        const offset = now - sent;
        const ready = state === 'ACTIVE';
        if (ready && (data.credentialAvailable !== true || !Number.isFinite(start) || !Number.isFinite(end) ||
            now < start || now >= end)) throw Error();
        if (ready && (reveal || unlock) && (typeof data.passcode !== 'string' || !/^\d{6}$/.test(data.passcode))) throw Error();
        if (ready && Date.now() + offset >= end) return clear('EXPIRED');
        const safe = { state, provider, podId, podName, podNumber, start, end, until, offset };
        if (unlock && provider === 'DEMO') {
          const response = await api.post(path, { podId, passcode: ready ? data.passcode : undefined }, options);
          if (!current(n)) return;
          const reply = response.data.data;
          if (!['ACCESS_GRANTED','ACCESS_DENIED'].includes(reply.result)) throw Error();
          setResult({ result: reply.result, reason: reply.reason, animateUntil: Date.now() + 650 });
          safe.until = reply.until;
          if (reply.result === 'ACCESS_DENIED') return clear('ACCESS_DENIED');
        }
        clearTimeout(expiry);
        tick(Date.now());
        if (!ready) setResult(null);
        if (ready) {
          const remaining = end - Date.now() - offset;
          if (remaining <= 0) return clear('EXPIRED');
          expiry = setTimeout(() => clear('EXPIRED'), remaining);
        }
        setPass(previous => ({ ...safe, passcode: ready ? (reveal ? data.passcode :
          previous?.provider === provider && previous?.podId === podId && previous?.end === end
            ? previous.passcode : undefined) : undefined }));
        if (['ACTIVE','NOT_YET','PAYMENT_PENDING','PREPARING','TEMPORARY_FAILURE'].includes(state)) {
          const delay = state === 'NOT_YET' ? Math.min(15000, start - now) : 4000;
          poll = setTimeout(() => ++reads >= 30 ? clear('REFRESH') : read(), Math.max(500, delay));
        }
      } catch (e) {
        if (current(n)) clear(e.response?.status === 403 ? 'ACCESS_DENIED' : 'ACCESS_FAILED');
      } finally {
        if (current(n)) setBusy(false);
      }
    }
    session.current = { read, clear };
    const timer = includeHistory ? setInterval(() => tick(Date.now()), 200) : null;
    read();
    if (includeHistory) api.get(path + '/history', options).then(({ data }) => {
      if (!controller.signal.aborted) setHistory(data.data.filter(row => row.demo && row.bookingId === id)
        .map(({ id, at, result, reason, podName, bookingId }) => ({ id, at, result, reason, podName, bookingId })));
    }).catch(() => { if (!controller.signal.aborted) setHistory(false); });
    return () => {
      controller.abort();
      clearTimeout(expiry);
      clearTimeout(poll);
      clearInterval(timer);
      session.current = null;
    };
  }, [id, path, revision, includeHistory]);

  const now = clock + pass?.offset;
  const state = pass?.state === 'ACTIVE' && now >= pass.end ? 'EXPIRED' : pass?.state;
  const active = state === 'ACTIVE' && now >= pass.start && now < pass.end;
  const remaining = pass?.until - now;
  const phase = busy ? 'VERIFYING' : active && remaining > 0
    ? remaining < 700 ? 'RELOCKING' : result?.animateUntil > clock ? 'UNLOCKING' : 'UNLOCKED'
    : 'LOCKED';
  const enabled = Boolean(pass?.podId) && pass.provider === 'DEMO' && phase === 'LOCKED';
  const countdown = state === 'NOT_YET' ? 'Available in ' + duration(pass.start - now)
    : active ? duration(pass.end - now) + ' remaining' : '';
  const retry = () => { session.current?.clear(); refresh(n => n + 1); };
  const toggle = () => {
    if (pass?.passcode) retry();
    else if (active && !busy) session.current?.read(true);
  };
  return { pass, state, countdown, active, phase, history, toggle, retry, enabled,
    request: () => enabled && session.current?.read(false, true),
    outcome: active && remaining > 0 ? 'Access granted' : '' };
}
