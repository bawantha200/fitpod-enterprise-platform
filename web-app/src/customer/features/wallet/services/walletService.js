import apiClient from '../../../../shared/services/api/apiClient';

export const getWallet = () => apiClient.get('/wallet');
export const listWalletTransactions = () => apiClient.get('/wallet/transactions?limit=100');
export const getWalletTopup = (orderId) => apiClient.get('/wallet/topups/' + encodeURIComponent(orderId));
export const createWalletTopup = (payload) => apiClient.post('/wallet/topups', payload);

export function walletBalance(wallet) {
  const value = wallet?.balance;
  if (!['string', 'number'].includes(typeof value) || !String(value).trim()) return null;
  return Number.isFinite(Number(value)) ? Number(value) : null;
}
