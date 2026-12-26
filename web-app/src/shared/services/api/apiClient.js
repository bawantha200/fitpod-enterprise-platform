import axios from 'axios';

const configuredBaseUrl = import.meta.env?.PROD ? '/api' : import.meta.env?.VITE_API_URL
  || import.meta.env?.VITE_API_BASE_URL
  || 'http://localhost:5000/api';
const normalizedBaseUrl = configuredBaseUrl.replace(/\/+$/, '');
const apiBaseUrl = normalizedBaseUrl.endsWith('/api')
  ? normalizedBaseUrl
  : `${normalizedBaseUrl}/api`;

const apiClient = axios.create({
  baseURL: apiBaseUrl,
  headers: {
    'Content-Type': 'application/json',
  },
  timeout: 10000,
});

apiClient.interceptors.request.use((config) => {
  const token = typeof window === 'undefined' ? null : window.localStorage.getItem('fitpod_token');
  if (token && !config.headers.has('Authorization')) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

apiClient.interceptors.response.use(
  (response) => response,
  (error) => {
    if (typeof window !== 'undefined' && !error.config?.customerValidation &&
        [401, 403].includes(error.response?.status)) {
      const token = window.localStorage.getItem('fitpod_token');
      if (token && error.config?.headers?.Authorization === 'Bearer ' + token) {
        window.dispatchEvent(new Event('fitpod-session-check'));
      }
    }
    return Promise.reject(error);
  }
);

export default apiClient;
