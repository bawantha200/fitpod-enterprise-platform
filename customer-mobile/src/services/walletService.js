// src/services/walletService.js

// paymentService.js eke use karana ekama backend URL eka
import { API_BASE_URL as CONFIG_API_URL } from '../config/api';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { TOKEN_KEY } from '../config/api';

const API_BASE_URL = CONFIG_API_URL.replace(/\/api\/?$/, '');

export const getWalletBalance = async () => {
  const token = await AsyncStorage.getItem(TOKEN_KEY);
  if (!token) throw new Error('Please log in to view your wallet.');

  const response = await fetch(`${API_BASE_URL}/api/wallet`, {
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
      'ngrok-skip-browser-warning': 'true', // ngrok nisa ona
    },
  });

  let json = null;
  try {
    json = await response.json();
  } catch (e) {
    // not JSON
  }

  if (!response.ok || !json?.success) {
    throw new Error(json?.message || `Request failed (${response.status})`);
  }

  return Number(json.data.balance) || 0;
};
