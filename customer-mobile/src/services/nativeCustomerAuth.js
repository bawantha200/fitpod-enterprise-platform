import { requireOptionalNativeModule } from 'expo';
import { Platform } from 'react-native';
import { API_BASE_URL, SIMPLE_LAN } from '../config/api';
import { createNativeAndroidSocialAuth } from './directSocialAuth';

const { normalizeApiUrl } = require('../config/apiUrl.cjs');

export function nativeCustomerAuth(link) {
  let normalized;
  try {
    const dev = typeof __DEV__ !== 'undefined' && __DEV__ === true;
    if (SIMPLE_LAN && (!dev || Platform.OS !== 'android' || !/^http:\/\/[\d.]+:5105\/api$/.test(API_BASE_URL))) {
      throw new Error('Invalid Simple LAN API.');
    }
    normalized = normalizeApiUrl(API_BASE_URL, {
      platform: Platform.OS,
      dev,
      allowInsecureDevLan: SIMPLE_LAN ? 'true' : process.env.EXPO_PUBLIC_ALLOW_INSECURE_DEV_LAN,
    });
  } catch {
    throw new Error('A secure FitPod API URL is required.');
  }
  const root = normalized.replace(/\/api$/i, '');
  const bridge = requireOptionalNativeModule('FitPodSocialAuth');
  return createNativeAndroidSocialAuth({
    linking: Boolean(link),
    platform: Platform.OS,
    bridge,
    googleClientId: process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID,
    async post(path, body) {
      const exchange = path === '/api/auth/google';
      const endpoint = root + (link && exchange ? `${path}/link` : path);
      const json = JSON.stringify(link && exchange ? { ...body, password: link.password } : body || {});
      return fetch(endpoint, {
        method: 'POST', redirect: 'error',
        headers: { 'Content-Type': 'application/json', ...(link && exchange ? { Authorization: `Bearer ${link.token}` } : {}) },
        body: json,
      });
    },
  });
}
