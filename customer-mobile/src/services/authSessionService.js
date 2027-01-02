import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';
import { API_BASE_URL, ACCESS_DEMO, LAN_DEVELOPMENT, SIMPLE_LAN, REMEMBER_KEY, TOKEN_KEY, USER_KEY } from '../config/api';

// HTTP test sessions must never import or erase a token from a different profile.
const LEGACY_TOKEN_KEYS = SIMPLE_LAN || ACCESS_DEMO ? [] : [TOKEN_KEY, 'authToken'];
const LEGACY_SESSION_KEYS = SIMPLE_LAN || ACCESS_DEMO ? [USER_KEY, REMEMBER_KEY]
  : [...LEGACY_TOKEN_KEYS, USER_KEY, 'user', 'fitpod_user', REMEMBER_KEY];
const SESSION_STATE_KEY = ACCESS_DEMO ? 'fitpod_access_097_state'
  : SIMPLE_LAN ? 'fitpod_simple_lan_session_state' : 'fitpod_session_storage_state';

const apiRoot = API_BASE_URL.replace(/\/+$/, '').replace(/\/api$/i, '');
const currentUserUrl = `${apiRoot}/api/auth/me`;
const logoutUrl = `${apiRoot}/api/auth/logout`;

let sessionRevision = 0;
let changingRevision = null;
let storageQueue = Promise.resolve();
let storageBlocked = false;
const rejectedSessionListeners = new Set();

export const getAuthSessionRevision = () => changingRevision === sessionRevision ? null : sessionRevision;
export const reserveAuthSessionRevision = () => ++sessionRevision;
export const isAuthSessionRevisionCurrent = revision => revision === sessionRevision;

const assertCurrentRevision = revision => {
  if (!isAuthSessionRevisionCurrent(revision)) throw new Error('Your FitPod session changed.');
};

export const runAuthSessionChange = async (operation, revision = reserveAuthSessionRevision()) => {
  assertCurrentRevision(revision);
  changingRevision = revision;
  try {
    return await operation(revision);
  } finally {
    if (changingRevision === revision) changingRevision = null;
  }
};

const mutateSessionStorage = (revision, operation) => {
  const result = storageQueue.then(() => {
    assertCurrentRevision(revision);
    return operation();
  });
  storageQueue = result.catch(() => {});
  return result;
};

const readCurrentToken = async () => {
  if (Platform.OS === 'web') {
    return window.localStorage.getItem(TOKEN_KEY);
  }
  return SecureStore.getItemAsync(TOKEN_KEY);
};

const writeCurrentToken = async token => {
  if (Platform.OS === 'web') {
    window.localStorage.setItem(TOKEN_KEY, token);
    return;
  }
  await SecureStore.setItemAsync(TOKEN_KEY, token);
};

const removeCurrentToken = async () => {
  if (Platform.OS === 'web') {
    window.localStorage.removeItem(TOKEN_KEY);
    return;
  }
  await SecureStore.deleteItemAsync(TOKEN_KEY);
};

const removeLegacyTokenCopies = async () => {
  // On web, AsyncStorage and localStorage share the same keyspace. Removing
  // TOKEN_KEY through AsyncStorage would also erase the new localStorage token.
  const legacyKeys = Platform.OS === 'web'
    ? LEGACY_TOKEN_KEYS.filter(key => key !== TOKEN_KEY)
    : LEGACY_TOKEN_KEYS;
  if (legacyKeys.length) await AsyncStorage.multiRemove(legacyKeys);
};

const readStorageState = async () => {
  const [[, state]] = await AsyncStorage.multiGet([SESSION_STATE_KEY]);
  if (storageBlocked || (state && state !== 'active')) return { token: null, canMigrate: false };
  return { token: await readCurrentToken(), canMigrate: !SIMPLE_LAN && !ACCESS_DEMO && !state };
};

// Persist a non-secret marker so interrupted multi-store updates fail closed on restart.
const blockSessionStorage = async () => {
  storageBlocked = true;
  await AsyncStorage.multiSet([[SESSION_STATE_KEY, 'blocked']]);
  const [[, state]] = await AsyncStorage.multiGet([SESSION_STATE_KEY]);
  if (state !== 'blocked') throw new Error('Could not block the saved FitPod session.');
  storageBlocked = false;
};

const activateSessionStorage = async () => {
  await AsyncStorage.multiSet([[SESSION_STATE_KEY, 'active']]);
  storageBlocked = false;
};

const readLegacyTokens = async () => {
  const values = await AsyncStorage.multiGet(LEGACY_TOKEN_KEYS);
  return new Set(values.map(([, value]) => value).filter(Boolean));
};

export const getStoredAuthToken = async (revision = sessionRevision, { migrate = true } = {}) => {
  await storageQueue;
  assertCurrentRevision(revision);
  const { token, canMigrate } = await readStorageState();
  assertCurrentRevision(revision);
  if (token || !canMigrate) return token;

  // Read legacy storage outside the queue. Revalidate before admitting any write.
  const legacyTokens = await readLegacyTokens();
  assertCurrentRevision(revision);
  if (legacyTokens.size === 0) return null;
  const [legacyToken] = legacyTokens;
  // A logout lookup must never choose a revocation target from conflicting copies.
  if (!migrate) return legacyTokens.size === 1 ? legacyToken : null;

  const migratedToken = await mutateSessionStorage(revision, async () => {
    const current = await readStorageState();
    assertCurrentRevision(revision);
    if (current.token || !current.canMigrate) return current.token;

    const confirmedTokens = await readLegacyTokens();
    assertCurrentRevision(revision);
    if (legacyTokens.size !== 1 || confirmedTokens.size !== 1 || !confirmedTokens.has(legacyToken)) {
      try {
        await blockSessionStorage();
      } catch {
        // Keep the in-memory block and leave all legacy evidence intact for restart.
      }
      return null;
    }

    await blockSessionStorage();
    await writeCurrentToken(legacyToken);
    if (await readCurrentToken() !== legacyToken) {
      throw new Error('Could not persist the migrated authentication token.');
    }
    await removeLegacyTokenCopies();
    await activateSessionStorage();
    console.info('[AuthSession] Legacy session migrated.');
    return legacyToken;
  });
  assertCurrentRevision(revision);
  return migratedToken;
};

export const saveAuthSession = (token, user, remember = true, revision = sessionRevision) => mutateSessionStorage(revision, async () => {
  await blockSessionStorage();
  await writeCurrentToken(token);
  if (await readCurrentToken() !== token) {
    throw new Error('Could not persist the authentication token.');
  }
  assertCurrentRevision(revision);
  await AsyncStorage.multiSet([
    [USER_KEY, JSON.stringify(user)],
    [REMEMBER_KEY, remember ? 'true' : 'false'],
  ]);
  await removeLegacyTokenCopies();
  assertCurrentRevision(revision);
  await activateSessionStorage();
  if (!isAuthSessionRevisionCurrent(revision)) {
    await blockSessionStorage();
    assertCurrentRevision(revision);
  }
  console.info('[AuthSession] Session saved.');
});

export const cacheRestoredSessionUser = (token, user, revision, isActive) => mutateSessionStorage(revision, async () => {
  const { token: currentToken } = await readStorageState();
  assertCurrentRevision(revision);
  if (!isActive() || currentToken !== token) return false;
  await AsyncStorage.multiSet([[USER_KEY, JSON.stringify(user)]]);
  return true;
});

export const clearAuthSession = (_reason, revision = sessionRevision, expectedToken, isActive = () => true) => mutateSessionStorage(revision, async () => {
  if (expectedToken !== undefined) {
    const { token } = await readStorageState();
    assertCurrentRevision(revision);
    if (!isActive() || token !== expectedToken) return false;
  }

  // A partial deletion must never turn an ambiguous legacy state into a
  // single migration candidate without a durable block already in place.
  try {
    await blockSessionStorage();
  } catch {
    throw new Error('Could not completely clear the saved FitPod session.');
  }
  const legacyKeys = Platform.OS === 'web'
    ? LEGACY_SESSION_KEYS.filter(key => key !== TOKEN_KEY)
    : LEGACY_SESSION_KEYS;
  const [legacyCleanup] = await Promise.allSettled([AsyncStorage.multiRemove(legacyKeys)]);
  const [tokenCleanup] = await Promise.allSettled([removeCurrentToken()]);
  if (legacyCleanup.status === 'rejected' || tokenCleanup.status === 'rejected') {
    throw new Error('Could not completely clear the saved FitPod session.');
  }
  console.info('[AuthSession] Session cleared.');
  return true;
});

export function subscribeToRejectedSession(listener) {
  rejectedSessionListeners.add(listener);
  return () => { rejectedSessionListeners.delete(listener); };
}

export async function invalidateRejectedSession(token, revision) {
  if (!token || revision === null || revision !== getAuthSessionRevision()) return;
  await runAuthSessionChange(async currentRevision => {
    let cleared;
    try {
      cleared = await clearAuthSession('request rejected', currentRevision, token);
    } catch {
      cleared = true;
      console.warn('[AuthSession] Saved session cleanup could not complete.');
    }
    if (!cleared || !isAuthSessionRevisionCurrent(currentRevision)) return;
    for (const listener of rejectedSessionListeners) listener();
  });
}

export function retryAfterMs(response) {
  const value = response.headers?.get?.('Retry-After');
  const milliseconds = /^\d+$/.test(value || '') ? Number(value) * 1000 : Date.parse(value) - Date.now();
  return Number.isFinite(milliseconds) ? Math.max(0, milliseconds) : 60_000;
}

export const revokeAuthSession = async token => {
  if (!token) return;

  let response;
  try {
    response = await fetch(logoutUrl, {
      method: 'POST',
      ...(LAN_DEVELOPMENT && { redirect: 'error' }),
      headers: { Authorization: `Bearer ${token}` },
    });
  } catch {
    throw new Error('Could not reach FitPod. Check your connection and try again.');
  }

  // An expired token is already unusable on the server, so it is safe to clear locally.
  if (response.status === 401) return;
  let result;
  try {
    result = await response.json();
  } catch {
    result = null;
  }
  if (!response.ok || result?.success !== true) {
    throw new Error('FitPod could not end your session. Please try again.');
  }
};

export const getCurrentUser = async token => {
  const controller = new AbortController();
  let timer;
  try {
    // Bound both connection and body reads, even if native fetch ignores abort.
    const deadline = new Promise((_, reject) => {
      timer = setTimeout(() => {
        reject(new Error('Session verification timed out.'));
        controller.abort();
      }, 10000);
    });
    const response = await Promise.race([fetch(currentUserUrl, {
      ...(LAN_DEVELOPMENT && { redirect: 'error' }),
      method: 'GET',
      headers: { Authorization: `Bearer ${token}` },
      signal: controller.signal,
    }), deadline]);
    if ([401, 403, 429].includes(response.status)) return { response, result: null };
    const result = await Promise.race([response.json(), deadline]);
    return { response, result };
  } finally {
    clearTimeout(timer);
  }
};

export const normalizeUser = user => ({
  ...user,
  userType: user.userType || user.user_type,
});
