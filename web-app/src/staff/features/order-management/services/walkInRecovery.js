import { matchesWalkInSale } from './walkInConfirmation.js';

// Operational Staff returns the validation message without a machine-readable code.
const rejectedConflicts = new Set([
  'One or more menu items are unavailable. Refresh the menu and try again.',
  'Promotion was not found or is unavailable.',
  'Promotion is inactive.',
  'Promotion is outside its configured time window.',
  'Promotion target configuration is inconsistent.',
  'Promotion has no selected product or category targets.',
  'Promotion eligibility configuration is invalid.',
  'Promotion is not available for this customer.',
  'Promotion audience configuration is inconsistent.',
  'This promotion requires an identified customer.',
  'No order items qualify for this promotion.',
  'Eligible items must have a positive subtotal.',
  'Promotion discount configuration is invalid.',
  'Promotion redemption limit has been reached.',
  'Customer promotion redemption limit has been reached.',
]);

export function walkInKey(id) {
  return typeof id === 'string' && id.trim() ? `fitpod.cafe.walk-in.v1.${id}` : null;
}

export function recoveryState(key) {
  if (!key) return 'unavailable';
  try {
    return localStorage.getItem(key) === null ? 'ready' : 'unresolved';
  } catch {
    return 'unavailable';
  }
}

// Track the exact reservation observed in this tab. A bare deletion is not a release.
// A missed event, replacement or unreadable storage must never authorize a retry.
const reservation = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const released = marker => 'released:' + marker;

export function observeWalkIn(key, previous, event, contended = false) {
  if (!key) return { state: 'unavailable' };
  try {
    const current = localStorage.getItem(key);
    if (previous?.state === 'blocked') return previous;
    const expected = previous?.marker;
    if (current !== null) {
      if (expected && current !== expected && current !== released(expected)) return { state: 'blocked' };
      if (reservation.test(current)) return { state: 'unresolved', marker: current };
      if (expected && current === released(expected)) return previous;
      return { state: 'blocked' };
    }
    if (expected && event?.isTrusted === true && event.key === key && event.storageArea === localStorage &&
        event.oldValue === released(expected) && event.newValue === null) return { state: 'ready' };
    if (expected || contended || previous?.state === 'waiting') return { state: 'waiting', marker: expected };
    return { state: 'ready' };
  } catch {
    if (contended || previous?.state === 'waiting' || previous?.state === 'blocked') return { state: 'blocked' };
    return { state: 'unavailable', marker: previous?.marker };
  }
}

// Only the locked submission path can publish a definitive same-document outcome.
const ownerControls = new WeakMap();

// One instance per browser document. Keep a fail-closed guard across component
// remounts even when the browser refuses to persist an observation.
export function createWalkInTab(storage = () => sessionStorage) {
  const failed = new Set();
  const subscribers = new Map();
  const owned = new Map();
  // Document-local evidence survives component remounts and browser storage loss.
  const observed = new Map();
  const resolutions = new Map();

  function subscribe(key, currentMarker, sync) {
    const listeners = subscribers.get(key) ?? new Set();
    subscribers.set(key, listeners);
    const listener = { currentMarker, sync };
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
      if (!listeners.size) subscribers.delete(key);
    };
  }
  const observationKey = key => key + '.observation';

  function read(key) {
    if (failed.has(key)) return 'blocked';
    const value = storage().getItem(observationKey(key));
    if (value === null || value === 'waiting' || reservation.test(value)) return value;
    return 'blocked';
  }

  function change(key, expected, next) {
    try {
      const store = storage();
      const name = observationKey(key);
      if (failed.has(key) || store.getItem(name) !== expected) return false;
      if (next === null) store.removeItem(name);
      else store.setItem(name, next);
      if (store.getItem(name) === next) return true;
    } catch {
      // Storage can become unavailable between the read and the write.
    }
    failed.add(key);
    return false;
  }

  function observe(key, previous, event, contended = false, persist = true) {
    if (!key) return { state: 'unavailable' };
    try {
      const saved = read(key);
      if (saved === 'blocked') return { state: 'blocked' };
      const pending = owned.get(key) ?? observed.get(key);
      if (pending && saved !== pending) {
        // Missing records cannot attest to a release. Never repair an owner's
        // missing slot or overwrite a different attempt during synchronization.
        if (pending === 'waiting') return { state: 'waiting', unbound: true };
        const primary = localStorage.getItem(key);
        if (saved !== null) {
          return saved === primary && reservation.test(saved)
            ? { state: 'unresolved', marker: saved } : { state: 'blocked' };
        }
        if (primary === null) return { state: 'waiting', marker: pending };
        if (primary !== pending) return { state: 'blocked' };
        if (owned.has(key)) return { state: 'unresolved', marker: pending };
      }
      // A remounted waiter cannot bind an unknown earlier attempt to a later sale.
      if (saved === 'waiting' && (previous?.state !== 'waiting' || previous.unbound)) {
        observed.set(key, 'waiting');
        return { state: 'waiting', unbound: true };
      }
      const known = saved && reservation.test(saved) ? saved : previous?.marker;
      if (previous?.marker && known !== previous.marker) return { state: 'blocked' };
      const prior = known ? { state: 'unresolved', marker: known } : previous;
      // Recheck on every sync, including the gap between render and subscription.
      const resolution = resolutions.get(key);
      if (known && previous?.marker === known && previous.state !== 'blocked' &&
          resolution?.marker === known) {
        // Neither outcome authorizes an observer to modify a newer reservation.
        if (saved !== null || localStorage.getItem(key) !== null) return { state: 'blocked' };
        return { state: 'ready', outcome: resolution.outcome };
      }
      // A browser event cannot attest to completion by this document's own writer.
      const externalEvent = owned.get(key) === known ? undefined : event;
      const next = previous?.state === 'blocked' ? previous : observeWalkIn(key, prior, externalEvent, contended);
      if (!owned.has(key) && (persist || !previous) &&
          (next.state === 'unresolved' || next.state === 'waiting')) {
        observed.set(key, next.marker ?? 'waiting');
      }
      if (!persist || next.state === 'unavailable') return next;
      if (next.state === 'ready') {
        if (saved === null) return next;
        // observeWalkIn checked this exact UUID, removal event and live owner slot.
        if (saved !== known || !change(key, saved, null)) return { state: 'blocked' };
        if (observed.get(key) === known) observed.delete(key);
        return next;
      }
      // A replacement cannot take over the earlier observation. Retain its ID
      // for the blocked state, which read() never treats as releasable.
      const value = next.state === 'blocked'
        ? (known ? 'blocked:' + known : 'blocked')
        : next.marker ?? 'waiting';
      if (value !== saved && !change(key, saved, value)) return { state: 'blocked' };
      return next;
    } catch {
      if (persist) failed.add(key);
      return { state: 'unavailable' };
    }
  }

  const tab = {
    subscribe,
    // React's render phase must not write storage.
    initial: key => observe(key, undefined, undefined, false, false),
    observe,
  };

  function finish(key, marker) {
    if (owned.get(key) !== marker || localStorage.getItem(key) !== null || !change(key, marker, null)) return false;
    // If the final check fails after removal, retain a document-local block.
    try {
      if (read(key) !== null || localStorage.getItem(key) !== null) {
        failed.add(key);
        return false;
      }
    } catch {
      failed.add(key);
      return false;
    }
    owned.delete(key);
    return true;
  }

  // Only reachable during setup, before invoking create and inside the Web Lock.
  function cancelSetup(key, marker) {
    const primary = localStorage.getItem(key);
    if (owned.get(key) !== marker || read(key) !== marker) return false;
    if (primary !== null) {
      if (primary !== marker || read(key) !== marker || localStorage.getItem(key) !== marker) return false;
      localStorage.removeItem(key);
    }
    return finish(key, marker);
  }

  ownerControls.set(tab, {
    prepare(key, marker) {
      if (owned.has(key) || observed.has(key)) return { state: 'unresolved' };
      const reserved = change(key, null, marker);
      if (!reserved) return { state: 'unavailable' };
      resolutions.delete(key);
      owned.set(key, marker);
      let prepared = false;
      try {
        try {
          localStorage.setItem(key, marker);
        } catch {
          return { state: 'unavailable', cleaned: cancelSetup(key, marker) };
        }
        const primary = localStorage.getItem(key);
        if (primary !== marker) {
          return { state: 'unavailable', cleaned: primary === null && cancelSetup(key, marker) };
        }
        if (read(key) !== marker) return { state: 'unavailable' };
        prepared = true;
        return null;
      } finally {
        // Unverified setup: leave both slots untouched, including replacements.
        if (!prepared && owned.get(key) === marker) failed.add(key);
      }
    },
    release(key, marker, outcome) {
      if (outcome !== 'confirmed' && outcome !== 'rejected') return false;
      if (owned.get(key) !== marker || read(key) !== marker || localStorage.getItem(key) !== marker) return false;
      // Preserve the cross-tab release transition under the lock.
      localStorage.setItem(key, released(marker));
      if (read(key) !== marker || localStorage.getItem(key) !== released(marker)) return false;
      localStorage.removeItem(key);
      if (!finish(key, marker)) return false;
      resolutions.set(key, { marker, outcome });
      for (const listener of [...(subscribers.get(key) ?? [])]) {
        if (!subscribers.get(key)?.has(listener)) continue;
        if (listener.currentMarker() === marker) listener.sync();
      }
      return true;
    },
  });
  return tab;
}

export const walkInTab = createWalkInTab();

// Reserve before POST so a refresh during the request also leaves protection.
// Only the originating request can release its own reservation on a definite result.
export async function submitWalkIn(key, submission, active, create, tab = walkInTab) {
  if (!key || !globalThis.navigator?.locks) return { state: 'unavailable' };
  let invoked = false;
  const owner = ownerControls.get(tab);
  try {
    return await navigator.locks.request(key, { ifAvailable: true }, async (lock) => {
      if (!lock) return { state: 'contended', observation: tab.observe(key, undefined, null, true) };
      if (!active()) return { state: 'unresolved' };
      const observation = tab.observe(key);
      if (observation.state !== 'ready') return { state: 'contended', observation };
      const marker = crypto.randomUUID();
      const setupFailure = owner.prepare(key, marker);
      if (setupFailure) return setupFailure;
      // No setup rollback is reachable after this point, even for a synchronous throw.
      invoked = true;
      const request = create(submission);
      let result;
      try {
        const order = await request;
        if (walkInKey(order?.staffId) !== key || !matchesWalkInSale(order, submission, order.staffId)) {
          return { state: 'unresolved' };
        }
        result = { state: 'ready', order };
      } catch (error) {
        // The Staff transport preserves HTTP status but loses backend error codes.
        // Only explicit input, access and known catalogue/promotion rejections are safe.
        const validation = [400, 401, 403, 422].includes(error?.status) ||
          (error?.status === 409 && rejectedConflicts.has(error.message));
        if (!validation) return { state: 'unresolved' };
        result = { state: 'ready', error };
      }
      const outcome = result.order ? 'confirmed' : 'rejected';
      return owner.release(key, marker, outcome) ? result : { state: 'unresolved' };
    });
  } catch {
    return { state: invoked ? 'unresolved' : 'unavailable' };
  }
}
