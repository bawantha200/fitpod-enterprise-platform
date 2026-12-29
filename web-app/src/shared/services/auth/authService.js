import apiClient from '../api/apiClient';
import { clearSession, saveSession } from './customerSession';

async function googleWeb(path, data, signal) {
  const response = await apiClient.post(`/auth/google/web${path}`, data, {
    baseURL: '/api', signal, validateStatus: () => true,
  });
  if (response.status !== 200 || response.data?.success !== true) {
    throw Object.assign(new Error('Google sign-in request failed.'), { code: response.data?.data?.code });
  }
  return response.data.data;
}

const authService = {
  async passwordSetup(action, body, signal) {
    const result = await apiClient.post('/auth/profile/password/setup/' + action, body, {
      baseURL: '/api', signal, timeout: 25000,
    });
    return result.data.data;
  },
  startGoogleWeb: signal => googleWeb('/nonce', {}, signal),
  async completeGoogleWeb(idToken, nonceProof, signal) {
    const session = await googleWeb('', { idToken, nonceProof }, signal);
    if (typeof session?.token !== 'string' || !session.token || typeof session.user?.id !== 'string' ||
        session.user.userType !== 'CUSTOMER') throw new Error('Invalid FitPod customer session.');
    return session;
  },
  async linkGoogleWeb(idToken, nonceProof, password, signal) {
    const result = await googleWeb('/link', { idToken, nonceProof, password }, signal);
    if (result?.linked !== true) throw new Error('Google link could not be confirmed.');
  },
  getCustomerProfile: async (signal) => {
    const response = await apiClient.get('/auth/profile', { signal });
    return response.data?.data;
  },
  saveCustomerProfile: async data => (await apiClient.patch('/auth/profile', data)).data.data,
  saveCustomerMeasurements: async data => (await apiClient.patch('/auth/profile/measurements', data)).data.data,
  changeCustomerPassword: async data => apiClient.post('/auth/profile/password', data),
  getProfilePhoto: async signal => {
    const response = await apiClient.get('/auth/profile/photo', { responseType: 'blob', signal });
    return response.status === 204 ? null : response.data;
  },
  saveProfilePhoto: async (file, signal) => (await apiClient.put('/auth/profile/photo', file, {
    headers: { 'Content-Type': file.type }, responseType: 'blob', signal,
  })).data,
  removeProfilePhoto: signal => apiClient.delete('/auth/profile/photo', { signal }),
  updateCustomerSession: (id, name) => {
    const user = authService.getCurrentUser();
    const token = authService.getToken();
    if (!token || user?.id !== id) return false;
    authService.saveSession(token, { ...user, name });
    return true;
  },
  clearCustomerSession: () => clearSession(),

  register: async ({ name, email, phone, password }, signal) => {
    const response = await apiClient.post('/auth/register', {
      name: name.trim(),
      email: email.trim().toLowerCase(),
      phone: phone.trim() || null,
      password,
    }, { signal });

    return response.data;
  },

  login: async (email, password) => {
    const response = await apiClient.post('/auth/login', {
      email: email.trim().toLowerCase(),
      password,
    });

    return response.data;
  },

  logout: async () => {
    window.dispatchEvent(new Event('fitpod-cafe-logout'));
    const token = localStorage.getItem('fitpod_token');
    if (token) {
      await apiClient.post('/auth/logout', {}, {
        headers: { Authorization: `Bearer ${token}` },
        validateStatus: status => status === 200 || status === 401,
      });
    }
    clearSession(token);
  },

  saveSession,

  getCurrentUser: () => {
    const user = localStorage.getItem('fitpod_user');

    return user ? JSON.parse(user) : null;
  },

  getToken: () => {
    return localStorage.getItem('fitpod_token');
  },
};

export default authService;
