import apiClient from '../../../../shared/services/api/apiClient';

export const getWallet = () => apiClient.get('/wallet');
export const listWalletTransactions = () => apiClient.get('/wallet/transactions?limit=100');
export const getWalletTopup = (orderId) => apiClient.get('/wallet/topups/' + encodeURIComponent(orderId));
export const createWalletTopup = (payload) => apiClient.post('/wallet/topups', payload);
