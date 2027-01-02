import axios from 'axios';
import { ACCESS_DEMO, API_BASE_URL, LAN_DEVELOPMENT, SIMPLE_LAN } from '../../config/api';
import { getAuthSessionRevision, getStoredAuthToken, invalidateRejectedSession } from '../authSessionService';

const apiClient = axios.create({
  baseURL: API_BASE_URL,
  timeout: 10000,
  headers: {
    'Content-Type': 'application/json',
  },
});
const requestSessions = new WeakMap();

apiClient.interceptors.request.use(async (config) => {
  if (LAN_DEVELOPMENT) {
    if (config.baseURL !== API_BASE_URL || typeof config.url !== 'string' || !/^\/(?!\/)[^\\\s#]+$/.test(config.url) ||
        /(?:^|\/)\.{1,2}(?:\/|$)/.test(config.url.split('?')[0])) {
      throw new Error('FitPod LAN requests must use the selected local API.');
    }
    config.maxRedirects = 0;
  }
  if (config.skipAuth === true) {
    if (typeof config.headers?.delete === 'function') config.headers.delete('Authorization');
    else if (config.headers) delete config.headers.Authorization;
    delete config.skipAuth;
    delete config.sessionRequiredMessage;
    return config;
  }
  const revision = SIMPLE_LAN || ACCESS_DEMO ? getAuthSessionRevision() : null;
  const token = await getStoredAuthToken();
  if (!token && config.sessionRequiredMessage) throw new Error(config.sessionRequiredMessage);
  delete config.skipAuth;
  delete config.sessionRequiredMessage;
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
    if (revision !== null) requestSessions.set(config, { token, revision });
  }
  return config;
});

if (LAN_DEVELOPMENT) {
  apiClient.interceptors.response.use(undefined, async error => {
    const session = requestSessions.get(error.config);
    if (error.response?.status === 401 && session) {
      await invalidateRejectedSession(session.token, session.revision);
    }
    if (error.code === 'ERR_NETWORK' || error.code === 'ECONNABORTED') {
      error.message = 'FitPod LAN unavailable. Check Wi-Fi, the backend and the selected development profile, then rescan the QR code.';
    }
    throw error;
  });
}

export default apiClient;
