import { Platform } from 'react-native';
const { resolveApiBaseUrl } = require('./apiUrl.cjs');

export const API_BASE_URL = resolveApiBaseUrl({
  configuredUrl: process.env.EXPO_PUBLIC_API_URL,
  platform: Platform.OS,
  dev: typeof __DEV__ !== 'undefined' && __DEV__ === true,
  allowInsecureDevLan: process.env.EXPO_PUBLIC_ALLOW_INSECURE_DEV_LAN,
});

// AsyncStorage keys (use these everywhere instead of hard-coded strings)
export const TOKEN_KEY = 'fitpod_token';
export const USER_KEY = 'fitpod_user';
export const REMEMBER_KEY = 'fitpod_remember';
