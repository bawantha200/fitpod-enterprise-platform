import { requireOptionalNativeModule } from 'expo';
import { Platform } from 'react-native';
import { API_BASE_URL } from '../config/api';
import { createNativeAndroidSocialAuth } from './directSocialAuth';

function isPrivateIPv4(hostname) {
  const octets = hostname.split('.');
  if (octets.length !== 4 || !octets.every(octet => /^(0|[1-9]\d{0,2})$/.test(octet) && Number(octet) <= 255)) {
    return false;
  }
  const [first, second] = octets.map(Number);
  return first === 10 || (first === 172 && second >= 16 && second <= 31) ||
    (first === 192 && second === 168);
}

export function nativeCustomerAuth(link) {
  const url = new URL(API_BASE_URL);
  const authority = API_BASE_URL.match(/^https?:\/\/([^/\\?#]+)/i)?.[1];
  // Match the configured HTTP host before URL normalization can reinterpret an IPv4 literal.
  const httpHost = authority?.match(/^([^:]+)(?::\d+)?$/)?.[1] ?? '';
  const loopback = httpHost === '127.0.0.1' || httpHost.toLowerCase() === 'localhost';
  const allowDevHttp = __DEV__ && url.protocol === 'http:' && (loopback ||
    (process.env.EXPO_PUBLIC_ALLOW_INSECURE_DEV_LAN === 'true' && isPrivateIPv4(httpHost)));

  if (!authority || authority.includes('@') || /[\\?#]/.test(API_BASE_URL) ||
      url.username || url.password || url.search || url.hash || (url.protocol !== 'https:' && !allowDevHttp)) {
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
