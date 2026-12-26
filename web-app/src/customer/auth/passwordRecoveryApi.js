import api from '../../shared/services/api/apiClient';
import axios from 'axios';

export async function requestPasswordReset(email, { profile = false } = {}) {
  const response = profile
    ? await api.post('/auth/forgot-password', { email, profile }, { timeout: 25000 })
    : await axios.post('/api/auth/forgot-password', { email }, { timeout: 15000 });
  if (response.status !== 202) throw new Error('Unexpected recovery response');
}
