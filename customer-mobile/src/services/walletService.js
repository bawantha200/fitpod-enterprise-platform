// src/services/walletService.js

// paymentService.js eke use karana ekama backend URL eka
const API_BASE_URL = (
  process.env.EXPO_PUBLIC_API_URL || 'https://hamstring-wobble-judo.ngrok-free.dev'
).replace(/\/api\/?$/, '');

export const getWalletBalance = async () => {
  const response = await fetch(`${API_BASE_URL}/api/wallet`, {
    headers: {
      'Content-Type': 'application/json',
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