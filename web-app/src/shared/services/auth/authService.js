import apiClient from '../api/apiClient';

const authService = {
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
    localStorage.removeItem('fitpod_token');
    localStorage.removeItem('fitpod_user');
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
