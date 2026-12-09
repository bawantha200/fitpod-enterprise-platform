import { requireOptionalNativeModule } from 'expo';
import { Platform } from 'react-native';
import { API_BASE_URL } from '../config/api';
import { createNativeAndroidSocialAuth } from './directSocialAuth';

export function nativeCustomerAuth(link) {
  const url = new URL(API_BASE_URL);
  const loopback = url.hostname === '127.0.0.1' || url.hostname === 'localhost';
  if (url.username || url.password || url.search || url.hash ||
      (url.protocol !== 'https:' && !(loopback && url.protocol === 'http:'))) {
    throw new Error('A secure FitPod API URL is required.');
  }
  const root = url.href.replace(/\/+$/, '').replace(/\/api$/i, '');
  return createNativeAndroidSocialAuth({
    linking: Boolean(link),
    platform: Platform.OS,
    bridge: requireOptionalNativeModule('FitPodSocialAuth'),
    googleClientId: process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID,
    facebookAppId: process.env.EXPO_PUBLIC_FACEBOOK_APP_ID,
    facebookClientToken: process.env.EXPO_PUBLIC_FACEBOOK_CLIENT_TOKEN,
    post(path, body) {
      const exchange = path === '/api/auth/google' || path === '/api/auth/facebook';
      return fetch(root + (link && exchange ? `${path}/link` : path), {
        method: 'POST', redirect: 'error',
        headers: { 'Content-Type': 'application/json', ...(link && exchange ? { Authorization: `Bearer ${link.token}` } : {}) },
        body: JSON.stringify(link && exchange ? { ...body, password: link.password } : body || {}),
      });
    },
  });
}
