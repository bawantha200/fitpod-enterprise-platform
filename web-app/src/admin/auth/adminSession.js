import { PortalApiError, portalError } from '../../shared/services/api/portalTransport.js';
import { createAdminAuthApi } from './adminAuthApi.js';

const signedOut = { status: 'signed-out' };

export function createAdminSession(api = createAdminAuthApi(), now = () => Date.now()) {
  let active;
  let state = signedOut;
  const listeners = new Set();

  function publish(next) {
    state = next;
    listeners.forEach(listener => listener());
  }

  function replace(next, snapshot) {
    const previous = active;
    active = next;
    previous?.controller.abort();
    publish(snapshot);
  }

  function clear(snapshot = signedOut) {
    replace(undefined, snapshot);
  }

  function checkExpiry() {
    if (active?.expiresAt <= now()) clear();
  }

  function current(attempt) {
    checkExpiry();
    if (attempt !== active) throw new PortalApiError('cancelled');
  }

  async function login(credentials) {
    if (state.status !== 'signed-out') throw new PortalApiError('cancelled');
    const startedAt = now();
    const attempt = { controller: new AbortController() };
    replace(attempt, { status: 'signing-in' });
    try {
      const { token, expiresIn, userId } = await api.login(credentials, attempt.controller.signal);
      current(attempt);
      Object.assign(attempt, { token, expiresAt: startedAt + expiresIn * 1000 });
      current(attempt);
      const user = await api.identity(token, attempt.controller.signal);
      current(attempt);
      if (user.id !== userId) throw new PortalApiError('response');
      publish({ status: 'signed-in', user, expiresAt: attempt.expiresAt });
    } catch (error) {
      current(attempt);
      clear();
      throw portalError(error);
    }
  }

  async function logout() {
    checkExpiry();
    if (!['signed-in', 'logout-failed'].includes(state.status)) return;
    const attempt = { ...active, controller: new AbortController() };
    replace(attempt, { status: 'signing-out', expiresAt: attempt.expiresAt });
    try {
      await api.logout(attempt.token, attempt.controller.signal);
      if (attempt === active) clear();
    } catch (error) {
      checkExpiry();
      if (attempt !== active) return;
      const safe = portalError(error);
      if (safe.kind === 'unauthorized') clear();
      else publish({ status: 'logout-failed', expiresAt: attempt.expiresAt, error: safe });
    }
  }

  async function request(options) {
    checkExpiry();
    if (state.status !== 'signed-in') throw new PortalApiError('unauthorized');
    const attempt = active;
    const signal = options.signal ? AbortSignal.any([options.signal, attempt.controller.signal]) : attempt.controller.signal;
    try {
      const result = await api.request({ ...options, signal }, attempt.token);
      current(attempt);
      if (signal.aborted) throw new PortalApiError('cancelled');
      return result;
    } catch (error) {
      current(attempt);
      if (signal.aborted) throw new PortalApiError('cancelled');
      const safe = portalError(error);
      if (safe.kind === 'unauthorized') clear();
      if (safe.kind === 'forbidden') clear({ status: 'forbidden' });
      throw safe;
    }
  }

  return {
    login, logout, request, checkExpiry, signOutLocally: () => clear(),
    getSnapshot: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
