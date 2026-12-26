import api from '../api/apiClient.js';

const listeners = new Set();
const guest = { status: 'unauthenticated' };
const loading = { status: 'initializing' };
const storedToken = () => typeof window === 'undefined' ? null : window.localStorage.getItem('fitpod_token');
let state = guest;
let activeToken;
let pending;
let timer;

export function snapshot() {
  const token = storedToken();
  if (!token) return guest;
  return token === activeToken ? state : loading;
}
function publish(next) {
  state = next;
  listeners.forEach(notify => notify());
}

// The untrusted timestamp only schedules a server check. Never use claims for authorization.
function deadline(token) {
  try {
    const payload = token.split('.')[1].replaceAll('-', '+').replaceAll('_', '/');
    return JSON.parse(atob(payload)).exp * 1000;
  } catch { return 0; }
}

function schedule(token, delay) {
  clearTimeout(timer);
  timer = setTimeout(() => {
    if (token === storedToken()) restore(true);
    else restore();
  }, delay);
}

export function clearSession(expected = storedToken()) {
  if (storedToken() !== expected) return;
  localStorage.removeItem('fitpod_token');
  localStorage.removeItem('fitpod_user');
  restore();
}

export function saveSession(token, user) {
  if (!token || !user?.id || user.userType !== 'CUSTOMER') throw new Error('Invalid customer session.');
  localStorage.setItem('fitpod_user', JSON.stringify(user));
  localStorage.setItem('fitpod_token', token);
  restore();
}

export async function restore(force = false) {
  const token = storedToken();
  if (!token) {
    pending = activeToken = null;
    clearTimeout(timer);
    if (state !== guest) publish(guest);
    return;
  }
  if (pending?.token === token || (!force && token === activeToken && state.status === 'authenticated')) return;
  const attempt = { token };
  pending = attempt;
  const current = () => pending === attempt && token === storedToken();
  clearTimeout(timer);
  const expiry = deadline(token);
  if (token !== activeToken || expiry <= Date.now() || state.status !== 'authenticated') publish(loading);
  activeToken = token;
  try {
    // Customer-only middleware checks signature, account status, session version and revocation.
    const result = await api.get('/auth/profile', {
      headers: { Authorization: 'Bearer ' + token }, customerValidation: true, timeout: 20000,
    });
    if (!current()) return;
    const profile = result.data?.data;
    if (!profile?.id || profile.accountStatus !== 'ACTIVE') throw new Error('Invalid profile response');
    const user = { id: profile.id, name: profile.name, email: profile.email, userType: 'CUSTOMER' };
    localStorage.setItem('fitpod_user', JSON.stringify(user));
    publish({ status: 'authenticated', user });
    schedule(token, Math.min(300000, Math.max(1000, expiry - Date.now() || 300000)));
  } catch (error) {
    if (!current()) return;
    if ([401, 403].includes(error.response?.status)) clearSession(token);
    else {
      if (state.status !== 'authenticated' || expiry <= Date.now()) publish({ ...loading, retry: true });
      schedule(token, 15000);
    }
  } finally {
    if (pending === attempt) pending = null;
  }
}

function sync(event) {
  if (event.type === 'storage' && event.key !== null && event.key !== 'fitpod_token') return;
  if (event.type === 'pageshow' && !event.persisted) return;
  if (document.visibilityState !== 'hidden' || event.type === 'storage') restore(true);
}

export function subscribe(notify) {
  listeners.add(notify);
  if (listeners.size === 1) {
    for (const event of ['storage', 'online', 'pageshow', 'fitpod-session-check']) window.addEventListener(event, sync);
    document.addEventListener('visibilitychange', sync);
    restore();
  }
  return () => {
    listeners.delete(notify);
    if (!listeners.size) {
      for (const event of ['storage', 'online', 'pageshow', 'fitpod-session-check']) window.removeEventListener(event, sync);
      document.removeEventListener('visibilitychange', sync);
      clearTimeout(timer);
      pending = activeToken = null;
      state = guest;
    }
  };
}
