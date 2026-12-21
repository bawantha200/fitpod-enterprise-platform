import { PortalApiError, portalError } from '../../shared/services/api/portalTransport.js';
import { createAdminAuthApi } from './adminAuthApi.js';
import { createAdminRefreshCoordinator } from './adminRefreshCoordinator.js';
import { createAdminTabSession } from './adminTabSession.js';

const warningMs = 60_000;
const renewEarlyMs = 30_000;
const cancelled = () => new PortalApiError('cancelled');
const unauthorized = () => new PortalApiError('unauthorized');

// Use elapsed time, independent of clock skew between the browser and API.
// The wall-time delta covers platforms whose monotonic clock pauses in sleep.
export function createAdminSessionClock(wall = () => Date.now(), monotonic = () => performance.now()) {
  const wallStart = wall();
  const monotonicStart = monotonic();
  let elapsed = 0;
  return () => (elapsed = Math.max(elapsed, wall() - wallStart, monotonic() - monotonicStart));
}

export function createAdminPersistentSession({
  api = createAdminAuthApi(undefined, { persistent: true }),
  tabs = createAdminTabSession(),
  now = createAdminSessionClock(),
} = {}) {
  let state = { status: 'initializing' };
  let context;
  let replacement;
  let renewFlight;
  let running = false;
  let generation = 0;
  const listeners = new Set();
  const rotate = createAdminRefreshCoordinator(api, tabs, now);

  function publish(next) {
    state = next;
    for (const listener of listeners) listener();
  }

  function replace(next, status, fields) {
    context?.controller.abort();
    context = next;
    publish({ status, ...fields });
  }

  function reset(status = 'signed-out') {
    tabs.clear(context?.selector ?? replacement?.selector);
    replacement = undefined;
    tabs.release();
    replace(undefined, status);
  }

  function abandon(target) {
    tabs.block(target.selector, 'abandoned');
    replacement = { selector: target.selector, email: target.user?.email.trim().toLowerCase(), abandoned: true };
    replace(undefined, 'signed-out', { localSignOut: true });
  }

  function lockFromStorage(target) {
    if (!target?.selector || target.loggingOut) return false;
    const status = tabs.blockedStatus(target.selector);
    if (!status) return false;
    if (status === 'abandoned') abandon(target);
    else lockForRetry(target);
    return true;
  }

  function lockForRetry(target) {
    replace({ ...target, controller: new AbortController(), loggingOut: true }, 'logout-failed',
      { error: new PortalApiError('unavailable') });
  }

  function remaining(target = context) {
    return target?.idleAt === undefined ? Infinity : target.idleAt - now();
  }

  function assertCurrent(target) {
    if (context !== target || target.controller.signal.aborted) throw cancelled();
    if (lockFromStorage(target)) throw cancelled();
    if (!target.loggingOut && remaining(target) <= 0) {
      reset('expired');
      throw cancelled();
    }
  }

  function showActive(target) {
    assertCurrent(target);
    const seconds = Math.ceil(remaining(target) / 1000);
    const warning = seconds <= warningMs / 1000;
    publish({ status: warning ? 'expiring' : 'signed-in', user: target.user,
      ...(warning && { seconds, continuing: Boolean(target.continuing), activityError: target.activityError }) });
  }

  function failure(target, error) {
    if (context !== target || target.controller.signal.aborted) return;
    if (remaining(target) <= 0) return reset('expired');
    const safe = portalError(error);
    if (safe.kind === 'unauthorized') reset('signed-out');
    else if (safe.kind === 'forbidden') reset('forbidden');
    else if (safe.kind !== 'cancelled') {
      target.token = undefined;
      target.recovering = true;
      if (state.status === 'expiring' && target.user) {
        target.activityError = safe;
        showActive(target);
      } else publish({ status: 'recoverable', error: safe });
    }
  }

  async function verify(target, result, startedAt) {
    assertCurrent(target);
    // iat is in whole seconds and may be almost one second before the database sample.
    // Once authenticated, keep the deadline from accepted activity. An in-flight
    // refresh may have sampled the earlier deadline before the activity committed.
    if (!target.user) {
      const idleAt = startedAt + result.idleMs - 1000;
      target.idleAt = Math.min(target.idleAt ?? Infinity, idleAt);
    }
    const accessAt = startedAt + result.accessMs;
    assertCurrent(target);
    const user = await api.identity(result.token, target.controller.signal);
    assertCurrent(target);
    if (user.id !== result.userId || (target.user && user.id !== target.user.id)) throw new PortalApiError('response');
    if (accessAt <= now()) throw new PortalApiError('unavailable');
    target.user = user;
    target.token = result.token;
    target.accessAt = accessAt;
    target.recovering = false;
    tabs.save(target.selector);
    showActive(target);
  }

  function renew(target, { probeFirst = false } = {}) {
    if (renewFlight?.target === target) return renewFlight.promise;
    const promise = (async () => {
      try {
        assertCurrent(target);
        if (target.user && state.status !== 'expiring') publish({ status: 'refreshing',
          ...(target.token && target.accessAt > now() && { user: target.user }) });
        const { result, startedAt } = await rotate(target, { probeFirst });
        await verify(target, result, startedAt);
      } catch (error) {
        failure(target, error);
        throw portalError(error);
      }
    })().finally(() => {
      if (renewFlight?.promise === promise) renewFlight = undefined;
    });
    renewFlight = { target, promise };
    return promise;
  }

  async function initialize() {
    const record = tabs.read();
    if (!record) return publish({ status: 'signed-out' });
    const target = { selector: record.selector, controller: new AbortController() };
    replace(target, 'restoring');
    try {
      const owned = await tabs.claim(record.selector, target.controller.signal);
      if (context !== target || target.controller.signal.aborted) return;
      if (!owned) return reset();
      if (record.status === 'logout-pending') return lockForRetry(target);
      if (record.status === 'abandoned') return abandon(target);
      if (lockFromStorage(target)) return;
      await renew(target, { probeFirst: true });
    } catch (error) {
      if (context === target && record.status === 'logout-pending') return lockForRetry(target);
      if (context === target && record.status === 'abandoned') return abandon(target);
      failure(target, error);
    }
  }

  function start() {
    if (running) return;
    running = true;
    const current = ++generation;
    tabs.listen((selector, type) => {
      if (type === 'logout-pending') {
        if (context?.selector === selector && !context.loggingOut) {
          tabs.block(selector, 'logout-pending');
          lockForRetry(context);
        }
      } else if (context?.selector === selector) reset();
      else if (replacement?.selector === selector) {
        replacement = undefined;
        tabs.clear(selector);
      }
    });
    queueMicrotask(() => {
      if (running && generation === current) void initialize();
    });
  }

  function stop() {
    running = false;
    generation++;
    replacement = undefined;
    tabs.stop();
    replace(undefined, 'initializing');
  }

  async function login(credentials) {
    if (!['signed-out', 'expired'].includes(state.status)) throw cancelled();
    const target = { controller: new AbortController() };
    replace(target, 'signing-in');
    const startedAt = now();
    try {
      const matchingTab = replacement && (!replacement.email || credentials.email.trim().toLowerCase() === replacement.email)
        ? replacement.selector : undefined;
      const result = await api.login(credentials, target.controller.signal, matchingTab);
      assertCurrent(target);
      target.selector = result.selector;
      replacement = undefined;
      const owned = await tabs.claim(target.selector, target.controller.signal);
      assertCurrent(target);
      if (!owned) throw new PortalApiError('response');
      await verify(target, result, startedAt);
    } catch (error) {
      assertCurrent(target);
      // Keep the selector in memory if identity verification had a temporary failure.
      if (target.selector) failure(target, error);
      else replace(undefined, 'signed-out', { localSignOut: Boolean(replacement?.abandoned) });
      throw portalError(error);
    }
  }

  function retry() {
    if (state.status !== 'recoverable' || !context?.selector) return;
    if (state.error.retryAt > Date.now()) return;
    const target = context;
    publish({ status: 'restoring' });
    void renew(target, { probeFirst: true }).catch(() => {});
  }

  function returnToSignIn() {
    if (state.status !== 'recoverable' || !context?.user) return reset();
    replacement = { selector: context.selector, email: context.user.email.trim().toLowerCase() };
    replace(undefined, 'signed-out');
  }

  function tick() {
    const target = context;
    if (!target || target.loggingOut) return;
    if (lockFromStorage(target)) return;
    const left = remaining(target);
    if (left <= 0) return reset('expired');
    if (!target.user || target.recovering) return;
    if (state.status !== 'expiring' && renewFlight?.target === target && target.accessAt <= now()) {
      if (state.user) publish({ status: 'refreshing' });
      return;
    }
    if (left <= warningMs && (state.status !== 'expiring' || state.seconds !== Math.ceil(left / 1000))) showActive(target);
    // A JWT capped by the idle deadline needs no automatic rotation at the end of inactivity.
    if (!target.continuing && target.accessAt <= now() + renewEarlyMs && target.idleAt - target.accessAt > 2000) {
      void renew(target).catch(() => {});
    }
  }

  async function bearer(target) {
    assertCurrent(target);
    if (!target.token || target.accessAt <= now() + 500) await renew(target, { probeFirst: target.recovering });
    assertCurrent(target);
    if (!target.token || target.accessAt <= now()) throw unauthorized();
    return target.token;
  }

  async function request(options) {
    tick();
    const target = context;
    if (!target?.user || target.loggingOut || target.recovering) throw unauthorized();
    const signal = options.signal ? AbortSignal.any([options.signal, target.controller.signal]) : target.controller.signal;
    const token = await bearer(target);
    if (signal.aborted) throw cancelled();
    try {
      const result = await api.request({ ...options, signal }, token);
      assertCurrent(target);
      if (signal.aborted) throw cancelled();
      return result;
    } catch (error) {
      assertCurrent(target);
      if (signal.aborted) throw cancelled();
      const safe = portalError(error);
      if (token === target.token && safe.kind === 'forbidden') reset('forbidden');
      if (token === target.token && safe.kind === 'unauthorized') {
        target.token = undefined;
        if (state.status !== 'expiring') publish({ status: 'refreshing' });
        void renew(target, { probeFirst: true }).catch(() => {});
      }
      // The failed business request is left to the caller. Mutations are never replayed.
      throw safe;
    }
  }

  async function activity(kind) {
    tick();
    const target = context;
    const validState = kind === 'continue' ? state.status === 'expiring'
      : ['signed-in', 'refreshing'].includes(state.status);
    if (!validState || !target?.user || target.activityPending) return;
    if (kind === 'foreground' && (target.nextActivityAt ?? 0) > now()) return;
    target.nextActivityAt = now() + 15_000;
    target.activityPending = true;
    target.continuing = kind === 'continue';
    target.activityError = undefined;
    if (target.continuing) showActive(target);
    try {
      const token = await bearer(target);
      const startedAt = now();
      const duration = await api.activity(kind, token, target.selector, target.controller.signal);
      assertCurrent(target);
      target.idleAt = startedAt + duration;
      showActive(target);
    } catch (error) {
      if (target !== context || remaining(target) <= 0) return tick();
      const safe = portalError(error);
      if (safe.kind === 'forbidden') return reset('forbidden');
      if (safe.kind === 'unauthorized') {
        // A bearer can expire while activity is in flight. Check the cookie and renew;
        // a Continue action requires an explicit retry after a rejected activity request.
        try { await renew(target, { probeFirst: true }); } catch { return; }
      }
      if (kind === 'continue') target.activityError = safe;
    } finally {
      target.activityPending = false;
      target.continuing = false;
      if (target === context && state.status === 'expiring' && remaining(target) > 0) showActive(target);
      tick();
    }
  }

  async function logout() {
    const previous = context;
    if (!previous?.selector || ['signing-out', 'restoring', 'signing-in'].includes(state.status)) return;
    const target = { ...previous, controller: new AbortController(), loggingOut: true };
    tabs.block(target.selector, 'logout-pending');
    replace(target, 'signing-out');
    if (!previous.loggingOut) tabs.notifyLogout(target.selector, 'logout-pending');
    try {
      try {
        await api.logout(undefined, target.controller.signal, target.selector);
      } catch (error) {
        if (portalError(error).kind !== 'unauthorized' || !target.token || target.accessAt <= now()) throw error;
        await api.logout(target.token, target.controller.signal, target.selector);
        // A bearer-only request cannot clear an HttpOnly cookie in an omit-credentials fetch.
        // Once revoked, the cookie path can acknowledge and clear a recognized spent cookie.
        try { await api.logout(undefined, target.controller.signal, target.selector); } catch { /* Revocation is confirmed. */ }
      }
      if (target !== context) return;
      tabs.notifyLogout(target.selector);
      reset();
    } catch (error) {
      if (target === context) publish({ status: 'logout-failed', error: portalError(error) });
    }
  }

  return {
    start, stop, login, retry, returnToSignIn, request, logout, tick, checkExpiry: tick,
    signOutLocally: () => context?.loggingOut ? abandon(context) : reset(),
    reportActivity: () => { void activity('foreground'); },
    continueSession: () => activity('continue'),
    getSnapshot: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
