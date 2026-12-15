import { Platform } from 'react-native';
import Constants from 'expo-constants';

// In development, detect the IP of the machine running the Expo dev server,
// so we don't have to edit .env when the laptop's IP changes.
const getDevHost = () => {
  const hostUri = Constants.expoConfig?.hostUri; // e.g. "192.168.1.5:8081"
  return hostUri ? hostUri.split(':')[0] : 'localhost';
};

const withApiPrefix = (baseUrl) => {
  const normalizedUrl = baseUrl.replace(/\/+$/, '');
  return /\/api$/i.test(normalizedUrl) ? normalizedUrl : `${normalizedUrl}/api`;
};

const getApiBaseUrl = () => {
  // 1. If EXPO_PUBLIC_API_URL is set (.env or eas.json), use it.
  //    Used for production builds, e.g. https://api.fitpod.com/api
  if (process.env.EXPO_PUBLIC_API_URL) {
    return withApiPrefix(process.env.EXPO_PUBLIC_API_URL);
  }

  // 2. Web: backend runs on the same machine
  if (Platform.OS === 'web') {
    return withApiPrefix('http://localhost:5000/api');
  }

  // 3. Development on a device/emulator: auto-detect the dev machine's IP
  return withApiPrefix(`http://${getDevHost()}:5000/api`);
};

export const API_BASE_URL = getApiBaseUrl();

// AsyncStorage keys (use these everywhere instead of hard-coded strings)
export const TOKEN_KEY = 'fitpod_token';
export const USER_KEY = 'fitpod_user';
export const REMEMBER_KEY = 'fitpod_remember';
