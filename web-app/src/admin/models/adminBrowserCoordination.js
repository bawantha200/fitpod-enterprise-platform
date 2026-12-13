import { PortalApiError } from '../../shared/services/api/portalTransport.js';
import { isTabSelector } from './adminAuthApi.js';

export const browserEnrollmentKey = 'fitpod.admin.browser-v1.enrollment';
const markerPrefix = 'fitpod.admin.browser-v1.logout.';
const activityKey = 'fitpod.admin.browser-v1.activity';
const probePrefix = 'fitpod.admin.browser-v1.storage-check.';
const lockName = 'fitpod.admin.browser-v1.cookies';

const unavailable = () => new PortalApiError('coordination');

function decode(raw, fields) {
  if (raw === null) return null;
  if (typeof raw !== 'string' || raw.length > 256) throw unavailable();
  try {
    const value = JSON.parse(raw);
    if (!value || value.version !== 1 || !isTabSelector(value.sessionRef)
      || Object.keys(value).length !== fields) throw unavailable();
    return value;
  } catch {
    throw unavailable();
  }
}

export function createAdminBrowserCoordination(browser = globalThis.window) {
  let channel;
  let storageListener;

  function storage() {
    try {
      if (browser?.localStorage) return browser.localStorage;
    } catch {
      throw unavailable();
    }
    throw unavailable();
  }

  function read(key) {
    try { return storage().getItem(key); } catch { throw unavailable(); }
  }

  function write(key, value) {
    try {
      const local = storage();
      local.setItem(key, value);
      if (local.getItem(key) !== value) throw unavailable();
    } catch { throw unavailable(); }
  }

  function remove(key) {
    try {
      const local = storage();
      local.removeItem(key);
      if (local.getItem(key) !== null) throw unavailable();
    } catch { throw unavailable(); }
  }

  function ready() {
    if (typeof browser?.navigator?.locks?.request !== 'function') throw unavailable();
    // Check a separate key so a storage probe cannot overwrite enrollment.
    const probeKey = probePrefix + globalThis.crypto.randomUUID();
    write(probeKey, '1');
    remove(probeKey);
  }

  function enrollment() {
    return decode(read(browserEnrollmentKey), 2)?.sessionRef ?? null;
  }

  function marker(sessionRef) {
    const value = decode(read(markerPrefix + sessionRef), 3);
    if (value && (value.sessionRef !== sessionRef || !['pending', 'abandoned'].includes(value.state))) throw unavailable();
    return value?.state ?? null;
  }

  function publish(message) {
    try { channel?.postMessage(message); } catch { /* Shared storage also delivers change hints. */ }
  }

  function enroll(sessionRef) {
    write(browserEnrollmentKey, JSON.stringify({ version: 1, sessionRef }));
    publish({ sessionRef });
  }

  function clear(sessionRef) {
    // Enrollment changes and marker removal run inside the cookie lock.
    try {
      removeEnrollment(sessionRef);
      remove(markerPrefix + sessionRef);
    } finally {
      publish({ sessionRef });
    }
  }

  function removeEnrollment(sessionRef) {
    if (enrollment() === sessionRef) remove(browserEnrollmentKey);
  }

  function block(sessionRef, state) {
    try {
      write(markerPrefix + sessionRef, JSON.stringify({ version: 1, sessionRef, state }));
    } catch {
      publish({ sessionRef, blocked: true });
      return false;
    }
    publish({ sessionRef, blocked: true });
    return true;
  }

  function notifyActivity(sessionRef, lastActivityAt) {
    const hint = { version: 1, sessionRef, lastActivityAt };
    try { write(activityKey, JSON.stringify(hint)); } catch { /* Focus and expiry still revalidate. */ }
    publish(hint);
  }

  function listen(listener) {
    storageListener = event => {
      if (event.key === activityKey && event.newValue) {
        try { listener(decode(event.newValue, 3)); } catch { /* Ignore malformed activity hints. */ }
      } else if (event.key === null || event.key === browserEnrollmentKey || event.key?.startsWith(markerPrefix)) listener();
    };
    browser?.addEventListener('storage', storageListener);
    try {
      if (browser?.BroadcastChannel) {
        channel = new browser.BroadcastChannel(lockName);
        channel.onmessage = ({ data }) => {
          if (isTabSelector(data?.sessionRef)) listener(data);
        };
      }
    } catch {
      // Storage events and authoritative checks are sufficient for fallback.
    }
  }

  function stop() {
    if (storageListener) browser?.removeEventListener('storage', storageListener);
    channel?.close();
    storageListener = channel = undefined;
  }

  function lock(work) {
    if (typeof browser?.navigator?.locks?.request !== 'function') throw unavailable();
    return browser.navigator.locks.request(lockName, work);
  }

  return { ready, enrollment, marker, enroll, clear, removeEnrollment, block, notifyActivity, listen, stop, lock };
}
