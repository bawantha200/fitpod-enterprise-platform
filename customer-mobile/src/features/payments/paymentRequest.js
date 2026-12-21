import apiClient from '../../services/api/apiClient';

// Wallet and legacy payment endpoints use the same success envelope.
export async function paymentRequest(url, { method = 'GET', data, sessionRequiredMessage } = {}) {
  let response;
  try {
    response = await apiClient.request({
      url, method, data,
      // Preserve the legacy write deadline. A client timeout cannot prove a charge failed.
      ...(method === 'POST' ? { timeout: 0 } : {}),
      sessionRequiredMessage: sessionRequiredMessage || 'Please log in before making a payment.',
      headers: { 'ngrok-skip-browser-warning': 'true' },
    });
  } catch (error) {
    if (!error.response) throw error;
    response = error.response;
  }
  if (response.status < 200 || response.status >= 300 || !response.data?.success) {
    throw new Error(response.data?.message || `Request failed (${response.status})`);
  }
  return response.data.data;
}
