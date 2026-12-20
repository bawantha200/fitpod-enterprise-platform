import { isTabSelector } from './adminAuthApi.js';

export const tabStorageKey = 'fitpod.admin.tab';
const logoutStates = new Set(['logout-pending', 'abandoned']);

function decode(value) {
  if (isTabSelector(value)) return { selector: value, status: 'active' };
  if (typeof value !== 'string' || value.length > 100) return undefined;
  try {
    const state = JSON.parse(value);
    if (isTabSelector(state?.selector) && logoutStates.has(state.status) && Object.keys(state).length === 2) {
      return { selector: state.selector, status: state.status };
    }
  } catch {
    // Malformed entries have no authority to restore a session.
  }
}

export function createAdminTabSession(browser = globalThis.window) {
  let channel;
  let held;
  const locks = browser?.navigator?.locks;

  function read() {
    try {
      const storage = browser.sessionStorage;
      const value = storage.getItem(tabStorageKey);
      const record = decode(value);
      const navigation = browser.performance.getEntriesByType('navigation')[0]?.type;
      const inherited = Boolean(browser.opener);
      if (inherited) browser.opener = null;
      const ambiguous = browser.document.wasDiscarded || navigation === 'back_forward';
      if (!record || inherited || (record.status === 'active' && ambiguous)) {
        if (value !== null) storage.removeItem(tabStorageKey);
        return undefined;
      }
      // If storage is read-only, require a password rather than restoring a selector
      // that this document might later be unable to retire on logout.
      if (record.status === 'active') storage.setItem(tabStorageKey, value);
      return record;
    } catch {
      return undefined;
    }
  }

  function save(selector) {
    try {
      browser.sessionStorage.setItem(tabStorageKey, selector);
    } catch {
      // Storage can be unavailable. Authentication continues in memory for this page.
    }
  }

  function clear(selector) {
    if (!isTabSelector(selector)) return;
    try {
      const storage = browser.sessionStorage;
      if (decode(storage.getItem(tabStorageKey))?.selector === selector) storage.removeItem(tabStorageKey);
    } catch {
      // A blocked storage area cannot be used to restore a session.
    }
  }

  function block(selector, status) {
    if (!isTabSelector(selector) || !logoutStates.has(status)) return;
    try {
      const storage = browser.sessionStorage;
      const current = decode(storage.getItem(tabStorageKey));
      if (current && current.selector !== selector) return;
      // One atomic storage write retires the restorable selector and keeps a
      // non-secret reference for a cookie-backed retry or password replacement.
      storage.setItem(tabStorageKey, JSON.stringify({ selector, status }));
    } catch {
      clear(selector);
    }
  }

  function blockedStatus(selector) {
    try {
      const record = decode(browser.sessionStorage.getItem(tabStorageKey));
      if (record?.selector === selector && logoutStates.has(record.status)) return record.status;
    } catch {
      // The in-memory controller still guards a pending logout.
    }
  }

  function stop() {
    held?.release();
    held = null;
    channel?.close();
    channel = null;
  }

  function listen(listener) {
    if (!browser?.BroadcastChannel) return;
    try {
      channel = new browser.BroadcastChannel('fitpod-admin-session');
      channel.onmessage = event => {
        if (['logout-pending', 'logout'].includes(event.data?.type) && isTabSelector(event.data.selector)) {
          listener(event.data.selector, event.data.type);
        }
      };
    } catch {
      // Server-side revocation remains authoritative.
    }
  }

  async function claim(selector, signal) {
    if (!locks) return !signal.aborted;
    if (held?.selector === selector) return !signal.aborted;
    held?.release();
    return new Promise((resolve, reject) => {
      locks.request('fitpod-admin-tab:' + selector, { ifAvailable: true }, lock => {
        if (!lock || signal.aborted) return resolve(false);
        return new Promise(release => {
          held = { selector, release };
          resolve(true);
        });
      }).catch(reject);
    });
  }

  function rotate(selector, signal, operation) {
    if (!locks) return operation();
    return locks.request('fitpod-admin-refresh:' + selector, { signal }, operation);
  }

  return {
    read, save, clear, block, blockedStatus,
    claim, rotate, listen, stop,
    notifyLogout: (selector, type = 'logout') => {
      try { channel?.postMessage({ type, selector }); } catch { /* Best-effort UI notification. */ }
    },
    release: () => { held?.release(); held = null; },
  };
}
