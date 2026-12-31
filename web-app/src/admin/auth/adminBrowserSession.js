import { PortalApiError, portalError } from '../../shared/services/api/portalTransport.js';
import { createAdminAuthApi } from './adminAuthApi.js';
import { createAdminBrowserCoordination } from './adminBrowserCoordination.js';
import { createAdminSessionClock } from './adminPersistentSession.js';

const cancelled = () => new PortalApiError('cancelled');
const unauthorized = () => new PortalApiError('unauthorized');
const pendingError = () => new PortalApiError('unavailable');
const warningMs = 60_000;
const renewMs = 30_000;
const statusThrottleMs = 5_000;
const terminal = new Set(['unauthorized', 'forbidden', 'session-mismatch']);

export function createAdminBrowserSession({
  api = createAdminAuthApi(undefined, { persistent: true, protocol: 'browser-v1' }),
  browser = createAdminBrowserCoordination(),
  now = createAdminSessionClock(),
  protocol = 'browser-v1',
} = {}) {
  let state = { status: 'initializing' };
  let current;
  let running = false;
  let available = false;
  let run = 0;
  const subscribers = new Set();

  function show(status, fields) {
    state = { status, ...fields };
    subscribers.forEach(listener => listener());
  }

  function change(target, status, fields) {
    const previous = current;
    const next = target && { ...target, controller: new AbortController() };
    current = next;
    show(status, fields);
    previous?.controller.abort();
    previous?.authorization?.controller.abort();
    return next;
  }

  function stateFor(target) {
    bound(target);
    const authorization = target.authorization;
    const left = target.deadline - now();
    if (!authorization || left <= 0 || authorization.accessAt <= now()) {
      show('restoring');
    } else if (left <= warningMs) {
      show('expiring', { user: authorization.user, sessionRef: target.ref, seconds: Math.ceil(left / 1000),
        continuing: target.continuing, activityError: target.activityError });
    } else {
      show('signed-in', { user: authorization.user, sessionRef: target.ref });
    }
  }

  function guard(target) {
    if (target !== current || target.controller.signal.aborted) throw cancelled();
  }

  function bound(target) {
    guard(target);
    if (browser.enrollment() !== target.ref || browser.marker(target.ref) || target.blocked) throw cancelled();
  }

  function assertAuthorization(target, authorization) {
    bound(target);
    if (target.authorization !== authorization || authorization.controller.signal.aborted) throw cancelled();
  }

  function applyTiming(target, data, started) {
    if (target.timing && (data.lastActivityAt < target.timing.lastActivityAt ||
      (data.lastActivityAt === target.timing.lastActivityAt && data.serverNow < target.timing.serverNow))) return;
    const deadline = started + data.idleExpiresAt - data.serverNow;
    target.deadline = target.timing?.lastActivityAt === data.lastActivityAt
      ? Math.max(target.deadline, deadline) : deadline;
    target.timing = data;
  }

  function failure(target, error, fallback = 'signed-out') {
    if (target !== current) return;
    observe();
    if (target !== current) return;
    const safe = portalError(error);
    if (safe.kind === 'cancelled') return;
    if (terminal.has(safe.kind)) {
      change({ ref: target.ref, exhausted: true }, safe.kind === 'forbidden' ? 'forbidden' : fallback);
    } else {
      change({ ref: target.ref }, 'recoverable', { error: safe });
    }
  }

  async function verify(target, auth, started, check) {
    check(target);
    if (target.ref && target.ref !== auth.sessionRef) throw new PortalApiError('response');
    const identity = await api.identity(auth.token, target.controller.signal);
    check(target);
    if (identity.id !== auth.userId || (target.userId && target.userId !== identity.id)) throw new PortalApiError('response');
    const accessAt = started + auth.accessExpiresAt - auth.serverNow;
    if (accessAt <= now()) throw unauthorized();
    return { user: identity, accessAt, token: auth.token, controller: new AbortController() };
  }

  function authorize(target, auth, authorization, started) {
    bound(target);
    applyTiming(target, auth, started);
    if (authorization.accessAt <= now() || target.deadline <= now()) throw unauthorized();
    const previous = target.authorization;
    target.userId = authorization.user.id;
    target.authorization = authorization;
    target.activity = target.continuing = false;
    target.activityError = undefined;
    previous?.controller.abort();
    stateFor(target);
  }

  async function status(target, { force = false } = {}) {
    bound(target);
    if (!force && target.lastStatusAt !== undefined && now() - target.lastStatusAt < statusThrottleMs) return;
    const started = now();
    const data = await api.status(target.ref, target.controller.signal);
    bound(target);
    target.lastStatusAt = started;
    applyTiming(target, data, started);
  }

  function renew(target, { probeFirst = false, fallback = 'signed-out' } = {}) {
    if (target.renewing) return target.renewing;
    target.renewing = (async () => {
      try {
        const verified = await browser.lock(async () => {
          bound(target);
          browser.ready();
          if (probeFirst) await status(target, { force: true });
          const refresh = async () => {
            bound(target);
            const started = now();
            // A dispatched cookie-changing request owns the lock through completion.
            return { data: await api.refresh(target.ref), started };
          };
          try { return await refresh(); } catch (error) {
            if (!['refresh-conflict', 'network', 'unavailable'].includes(portalError(error).kind)) throw error;
            await status(target, { force: true });
            return refresh();
          }
        });
        const authorization = await verify(target, verified.data, verified.started, bound);
        authorize(target, verified.data, authorization, verified.started);
        return true;
      } catch (error) {
        failure(target, error, target.deadline <= now() ? 'expired' : fallback);
        return false;
      } finally {
        target.renewing = undefined;
        verifyQueuedActivity(target);
      }
    })();
    return target.renewing;
  }

  function restore(ref) {
    const target = change({ ref }, 'restoring');
    void renew(target, { probeFirst: true });
  }

  function recoverAuthorization(target) {
    // A replacement target invalidates all work from before the bearer denial.
    const { ref, userId, timing, deadline, nextActivity } = target;
    const recovery = change({ ref, userId, timing, deadline, nextActivity }, 'restoring');
    void renew(recovery, { probeFirst: true });
  }

  function checkDeadline(target) {
    if (!target.authorization) return;
    const wasDue = target.deadline <= now();
    if ((wasDue || target.authorization.accessAt <= now()) && state.status !== 'restoring') show('restoring');
    if (target.checking || target.renewing) return;
    target.checking = (async () => {
      try {
        // A status probe should sample the cookie after any peer's rotation has landed.
        await browser.lock(() => status(target));
        bound(target);
        if (target.deadline <= now()) throw unauthorized();
        if (target.authorization.accessAt <= now()) await renew(target, { probeFirst: true, fallback: 'expired' });
        else stateFor(target);
      } catch (error) {
        failure(target, error, wasDue || target.deadline <= now() ? 'expired' : 'signed-out');
      } finally {
        target.checking = undefined;
        verifyQueuedActivity(target);
      }
    })();
  }

  function verifyQueuedActivity(target) {
    const newer = target.activityHint > target.timing?.lastActivityAt;
    if (target === current && !target.checking && !target.renewing && newer &&
      ['signed-in', 'expiring'].includes(state.status)) {
      target.activityHint = undefined;
      checkDeadline(target);
    }
  }

  function observe(hint, revalidate = false) {
    if (!running || !available) return;
    try {
      const ref = browser.enrollment();
      const marker = ref && browser.marker(ref);
      if (state.status === 'signing-in') return; // The cookie lock and login guards check enrollment again.
      if (current?.blocked && (current.ref === ref || (!ref && current.markerFailed))) {
        if (marker === 'abandoned' && state.status === 'logout-failed') show('signed-out', { localSignOut: true });
        return;
      }
      if (!ref) {
        if (current) change(undefined, 'signed-out');
        else if (state.status === 'initializing') show('signed-out');
        return;
      }
      if (marker || (hint?.blocked === true && hint.sessionRef === ref && current?.ref === ref)) {
        if (current?.ref === ref && current.blocked) return;
        const previous = current?.ref === ref ? current : undefined;
        const logoutBearer = previous?.authorization;
        change({ ref, blocked: true, logoutBearer },
          marker === 'abandoned' ? 'signed-out' : 'logout-failed',
          marker === 'abandoned' ? { localSignOut: true } : { error: pendingError() });
        return;
      }
      if (current?.ref !== ref) return restore(ref);
      if (!current.authorization || current.exhausted || state.status === 'recoverable') return;
      if (hint?.sessionRef === ref && Number.isFinite(hint.lastActivityAt)
        && hint.lastActivityAt > current.timing.lastActivityAt) {
        if (current.checking || current.renewing) current.activityHint = Math.max(current.activityHint ?? 0, hint.lastActivityAt);
        else checkDeadline(current);
      } else if (revalidate) {
        if (current.deadline <= now() || current.authorization.accessAt <= now()) show('restoring');
        checkDeadline(current);
      }
    } catch (error) {
      if (!current?.blocked) change(undefined, 'recoverable', { error: portalError(error) });
    }
  }

  function start() {
    if (running) return;
    running = true;
    const started = ++run;
    try {
      if (protocol !== 'browser-v1') throw new PortalApiError('configuration');
      browser.ready();
      available = true;
      browser.listen(observe);
      queueMicrotask(() => { if (run === started) observe(); });
    } catch (error) {
      show('recoverable', { error: portalError(error) });
    }
  }

  function stop() {
    run++;
    running = false;
    available = false;
    browser.stop();
    change(undefined, 'initializing');
  }

  async function login(credentials) {
    if (!['signed-out', 'expired'].includes(state.status)) throw cancelled();
    browser.ready();
    const before = browser.enrollment();
    const marker = before && browser.marker(before);
    if (marker === 'pending') throw cancelled();
    const target = change({}, 'signing-in');
    const check = () => {
      guard(target);
      if (browser.enrollment() !== before || (before && browser.marker(before)) !== marker) throw cancelled();
    };
    try {
      const { auth, authorization, started } = await browser.lock(async () => {
        browser.ready();
        check();
        let replacement;
        if (marker === 'abandoned') {
          try {
            const prior = await api.status(undefined, target.controller.signal);
            if (prior.sessionRef !== before) throw new PortalApiError('session-mismatch', { status: 409 });
            replacement = prior.sessionRef;
          } catch (error) {
            // The password endpoint checks any cookie the browser still has.
            // An absent or spent cookie cannot prove an expected reference here.
            if (portalError(error).kind !== 'unauthorized') throw error;
          }
          check();
        }
        const started = now();
        const auth = await api.login(credentials, undefined, replacement);
        let authorization;
        try {
          authorization = await verify(target, auth, started, check);
          check();
        } catch (error) {
          if (portalError(error).kind === 'cancelled' && before && browser.enrollment() === before &&
            browser.marker(before) === 'pending') {
            // A peer asked to sign out while this password request was in flight.
            // Retire the newly issued family before allowing another cookie writer.
            try { await api.logout(undefined, undefined, auth.sessionRef); } catch { /* Never enroll the orphan family. */ }
          }
          throw error;
        }
        browser.enroll(auth.sessionRef);
        target.ref = auth.sessionRef;
        return { auth, authorization, started };
      });
      authorize(target, auth, authorization, started);
    } catch (error) {
      if (current === target) {
        change({ ref: before, exhausted: true, blocked: marker === 'abandoned' }, 'signed-out',
          { localSignOut: marker === 'abandoned' });
        observe();
      }
      throw portalError(error);
    }
  }

  function tick() {
    observe();
    const target = current;
    const authorization = target?.authorization;
    if (!authorization) return;
    if (target.deadline <= now() || authorization.accessAt <= now()) {
      if (state.status !== 'restoring') show('restoring');
      checkDeadline(target);
    } else {
      const seconds = Math.ceil((target.deadline - now()) / 1000);
      if (seconds <= 60 && state.seconds !== seconds) {
        try { stateFor(target); } catch (error) { return failure(target, error); }
      }
      if (!target.checking && !target.continuing && authorization.accessAt - now() <= renewMs
        && target.deadline - authorization.accessAt > 2000) void renew(target);
    }
  }

  async function request(options) {
    tick();
    const target = current;
    const authorization = target?.authorization;
    if (!authorization || !['signed-in', 'expiring'].includes(state.status)) throw unauthorized();
    assertAuthorization(target, authorization);
    const signal = options.signal ? AbortSignal.any([options.signal, authorization.controller.signal]) : authorization.controller.signal;
    if (signal.aborted) throw cancelled();
    try {
      const result = await api.request({ ...options, signal }, authorization.token);
      assertAuthorization(target, authorization);
      if (signal.aborted || target.deadline <= now() || authorization.accessAt <= now()) throw cancelled();
      return result;
    } catch (error) {
      assertAuthorization(target, authorization);
      const safe = portalError(error);
      if (safe.kind === 'unauthorized') recoverAuthorization(target);
      else if (terminal.has(safe.kind)) failure(target, safe);
      else if (signal.aborted) throw cancelled();
      throw safe;
    }
  }

  async function activity(kind) {
    const target = current;
    const authorization = target?.authorization;
    if (!authorization || target.activity || (kind === 'continue' ? state.status !== 'expiring' : state.status !== 'signed-in')) return;
    if (kind === 'foreground' && now() < (target.nextActivity ?? 0)) return;
    target.nextActivity = now() + 15_000;
    target.activity = true;
    target.continuing = kind === 'continue';
    target.activityError = undefined;
    try {
      assertAuthorization(target, authorization);
      if (target.continuing) stateFor(target);
      const started = now();
      const result = await api.activity(kind, authorization.token, target.ref, authorization.controller.signal);
      assertAuthorization(target, authorization);
      applyTiming(target, result, started);
      if (result.extended) browser.notifyActivity(target.ref, result.lastActivityAt);
    } catch (error) {
      if (target !== current || target.authorization !== authorization) return;
      const safe = portalError(error);
      if (safe.kind === 'unauthorized') recoverAuthorization(target);
      else if (terminal.has(safe.kind) || safe.kind === 'cancelled') failure(target, safe);
      else if (kind === 'continue') target.activityError = safe;
    } finally {
      if (target === current && target.authorization === authorization) {
        target.activity = target.continuing = false;
        if (!target.checking) {
          try { stateFor(target); } catch (error) { failure(target, error); }
        }
      }
    }
  }

  async function logout() {
    const previous = current;
    if (!previous?.ref || state.status === 'signing-out' || state.status === 'signing-in') return;
    const logoutBearer = previous.authorization ?? previous.logoutBearer;
    const target = change({ ref: previous.ref, blocked: true, logoutBearer }, 'signing-out');
    target.markerFailed = !browser.block(target.ref, 'pending');
    let confirmed = false;
    try {
      await browser.lock(async () => {
        guard(target);
        let enrolled;
        try { enrolled = browser.enrollment(); } catch (error) {
          if (!target.markerFailed) throw error;
        }
        if (enrolled && enrolled !== target.ref) throw cancelled();
        if (target.markerFailed) {
          try { browser.removeEnrollment(target.ref); } catch { /* Still attempt server revocation. */ }
        }
        try {
          await api.logout(undefined, undefined, target.ref);
        } catch (error) {
          if (portalError(error).kind !== 'unauthorized' || !logoutBearer || logoutBearer.accessAt <= now()) throw error;
          await api.logout(logoutBearer.token, undefined, target.ref);
          try { await api.logout(undefined, undefined, target.ref); } catch { /* Bearer already confirmed revocation. */ }
        }
        confirmed = true;
        browser.clear(target.ref);
      });
      if (target === current) change(undefined, 'signed-out');
    } catch (error) {
      if (target !== current) return;
      if (confirmed) change({ ref: target.ref, blocked: true }, 'signed-out');
      else if (portalError(error).kind === 'cancelled') observe();
      else show('logout-failed', { error: portalError(error) });
    }
  }

  return {
    start, stop, tick, login, logout, request,
    checkExpiry(revalidate = false) { observe(undefined, revalidate === true); tick(); },
    retry() {
      if (state.error?.retryAt > Date.now()) return;
      stop();
      start();
    },
    returnToSignIn() { change({ ref: current?.ref, exhausted: true }, 'signed-out'); },
    signOutLocally() {
      if (current?.blocked && current.ref) {
        const ref = current.ref;
        const markerFailed = !browser.block(ref, 'abandoned');
        change({ ref, blocked: true, markerFailed }, 'signed-out', { localSignOut: true });
        if (markerFailed) void browser.lock(() => browser.removeEnrollment(ref)).catch(() => {});
      } else change({ ref: current?.ref, exhausted: true }, 'signed-out');
    },
    reportActivity: () => { void activity('foreground'); },
    continueSession: () => activity('continue'),
    getSnapshot: () => state,
    subscribe(listener) {
      subscribers.add(listener);
      return () => subscribers.delete(listener);
    },
  };
}
