import { Platform } from 'react-native';
const { resolveApiBaseUrl } = require('./apiUrl.cjs');

const dev = typeof __DEV__ !== 'undefined' && __DEV__ === true;
const profile = Platform.OS === 'web' ? undefined : process.env.EXPO_PUBLIC_FITPOD_PROFILE;
export const SIMPLE_LAN = dev && profile === 'lan';
export const ACCESS_DEMO = dev && profile === 'access-demo';
if (ACCESS_DEMO && process.env.EXPO_PUBLIC_API_URL !== 'https://127.0.0.1:5297/api') {
  throw new Error('Isolated access requires the dedicated USB HTTPS endpoint.');
}
export const LAN_DEVELOPMENT = SIMPLE_LAN || ACCESS_DEMO || (dev && profile === 'lan-secure');
export const API_BASE_URL = resolveApiBaseUrl({
  configuredUrl: process.env.EXPO_PUBLIC_API_URL,
  platform: Platform.OS,
  dev,
  profile,
  scriptUrl: LAN_DEVELOPMENT && Platform.OS === 'android'
    ? require('react-native').TurboModuleRegistry?.get?.('SourceCode')?.getConstants?.()?.scriptURL
    : undefined,
  allowInsecureDevLan: process.env.EXPO_PUBLIC_ALLOW_INSECURE_DEV_LAN,
});

// AsyncStorage keys (use these everywhere instead of hard-coded strings)
const storagePrefix = ACCESS_DEMO ? 'fitpod_access_097' : SIMPLE_LAN ? 'fitpod_simple_lan' : 'fitpod';
export const TOKEN_KEY = storagePrefix + '_token';
export const USER_KEY = storagePrefix + '_user';
export const REMEMBER_KEY = storagePrefix + '_remember';
