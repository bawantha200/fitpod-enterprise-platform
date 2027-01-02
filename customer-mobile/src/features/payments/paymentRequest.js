import apiClient from '../../services/api/apiClient';

// Wallet and legacy payment endpoints use the same success envelope.
export async function paymentRequest(url, { method = 'GET', data, timeout, sessionRequiredMessage } = {}) {
  let response;
  try {
    response = await apiClient.request({
      url, method, data,
      ...(method === 'POST' || timeout ? { timeout: timeout ?? 15000 } : {}),
      sessionRequiredMessage: sessionRequiredMessage || 'Please sign in before making a payment.',
      headers: { 'ngrok-skip-browser-warning': 'true' },
    });
  } catch (error) {
    if (!error.response) throw error;
    response = error.response;
  }
  if (response.status < 200 || response.status >= 300 || !response.data?.success) {
    const payHereUnavailable = response.status === 503 && response.data?.code === 'PAYHERE_UNAVAILABLE';
    const error = new Error(payHereUnavailable ? 'PayHere is temporarily unavailable. Please try again later.' : response.status >= 500
      ? 'Payment is temporarily unavailable. Check your wallet before retrying.'
      : response.data?.message || 'The payment request could not be completed.');
    if (response.data?.code === 'WALLET_INACTIVE') error.code = 'WALLET_INACTIVE';
    error.status = response.status;
    throw error;
  }
  return response.data.data;
}
