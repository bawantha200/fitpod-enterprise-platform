import { Platform } from 'react-native';

// .env එකේ EXPO_PUBLIC_API_URL එකට /api ඇතුළුව දාන්න.
// උදා: EXPO_PUBLIC_API_URL=http://10.62.108.206:5000/api
export const API_BASE_URL =
  process.env.EXPO_PUBLIC_API_URL ||
  (Platform.OS === 'web'
    ? 'http://localhost:5000/api'
    : 'http://10.62.108.206:5000/api');

// AsyncStorage keys (හැම තැනම මේවා පාවිච්චි කරන්න)
export const TOKEN_KEY = 'fitpod_token';
export const USER_KEY = 'fitpod_user';
export const REMEMBER_KEY = 'fitpod_remember';