import axios from 'axios';
import { API_BASE_URL } from '../../config/api';
import { getStoredAuthToken } from '../authSessionService';

const apiClient = axios.create({
  baseURL: API_BASE_URL,
  timeout: 10000,
  headers: {
    'Content-Type': 'application/json',
  },
});

apiClient.interceptors.request.use(async (config) => {
  if (config.skipAuth === true) {
    if (typeof config.headers?.delete === 'function') config.headers.delete('Authorization');
    else if (config.headers) delete config.headers.Authorization;
    delete config.skipAuth;
    delete config.sessionRequiredMessage;
    return config;
  }
  const token = await getStoredAuthToken();
  if (!token && config.sessionRequiredMessage) throw new Error(config.sessionRequiredMessage);
  delete config.skipAuth;
  delete config.sessionRequiredMessage;
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

export default apiClient;
