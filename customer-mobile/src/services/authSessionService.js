import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';
import { API_BASE_URL, REMEMBER_KEY, TOKEN_KEY, USER_KEY } from '../config/api';

const LEGACY_TOKEN_KEYS = [TOKEN_KEY, 'authToken'];
const LEGACY_SESSION_KEYS = [...LEGACY_TOKEN_KEYS, USER_KEY, 'user', 'fitpod_user', REMEMBER_KEY];

const apiRoot = API_BASE_URL.replace(/\/+$/, '').replace(/\/api$/i, '');
const currentUserUrl = `${apiRoot}/api/auth/me`;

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

export const getStoredAuthToken = async () => {
  const storedToken = await readCurrentToken();
  if (storedToken) return storedToken;

  // Migrate sessions saved by older app versions from AsyncStorage.
  const legacyValues = await AsyncStorage.multiGet(LEGACY_TOKEN_KEYS);
  const legacyToken = legacyValues.find(([, value]) => value)?.[1];
  if (!legacyToken) return null;

  await writeCurrentToken(legacyToken);
  await removeLegacyTokenCopies();
  if (await readCurrentToken() !== legacyToken) {
    throw new Error('Could not persist the migrated authentication token.');
  }
  console.info('[AuthSession] Migrated a saved token to persistent session storage.');
  return legacyToken;
};

export const saveAuthSession = async (token, user, remember = true) => {
  await writeCurrentToken(token);
  await AsyncStorage.multiSet([
    [USER_KEY, JSON.stringify(user)],
    [REMEMBER_KEY, remember ? 'true' : 'false'],
  ]);
  await removeLegacyTokenCopies();
  if (await readCurrentToken() !== token) {
    throw new Error('Could not persist the authentication token.');
  }
  console.info(`[AuthSession] Token saved successfully to ${Platform.OS === 'web' ? 'browser localStorage' : 'SecureStore'}.`);
};

export const clearAuthSession = async reason => {
  console.info(`[AuthSession] Clearing saved token: ${reason}.`);
  await Promise.all([
    removeCurrentToken(),
    AsyncStorage.multiRemove(LEGACY_SESSION_KEYS),
  ]);
};

export const getCurrentUser = async token => {
  console.info(`[AuthSession] Requesting current user from ${currentUserUrl}.`);
  const response = await fetch(currentUserUrl, {
    method: 'GET',
    headers: { Authorization: `Bearer ${token}` },
  });
  console.info(`[AuthSession] /api/auth/me responded with HTTP ${response.status}.`);
  const result = await response.json();
  return { response, result };
};

export const normalizeUser = user => ({
  ...user,
  userType: user.userType || user.user_type,
});
