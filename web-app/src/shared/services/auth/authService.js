import apiClient from '../api/apiClient';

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
  startGoogleWeb: signal => googleWeb('/nonce', {}, signal),
  async completeGoogleWeb(idToken, nonceProof, signal) {
    const session = await googleWeb('', { idToken, nonceProof }, signal);
    if (typeof session?.token !== 'string' || !session.token || typeof session.user?.id !== 'string' ||
        session.user.userType !== 'CUSTOMER') throw new Error('Invalid FitPod customer session.');
    return session;
  },
  getCustomerProfile: async (signal) => {
    const response = await apiClient.get('/auth/me', { signal });
    return response.data?.data;
  },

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

  logout: () => {
    const token = localStorage.getItem('fitpod_token');
    localStorage.removeItem('fitpod_token');
    localStorage.removeItem('fitpod_user');
    if (token) {
      return apiClient.post('/auth/logout', {}, {
        headers: { Authorization: `Bearer ${token}` }, validateStatus: () => true,
      }).catch(() => {});
    }
  },

  saveSession: (token, user) => {
    localStorage.setItem('fitpod_token', token);
    localStorage.setItem('fitpod_user', JSON.stringify(user));
  },

  getCurrentUser: () => {
    const user = localStorage.getItem('fitpod_user');

    return user ? JSON.parse(user) : null;
  },

  getToken: () => {
    return localStorage.getItem('fitpod_token');
  },
};

export default authService;
