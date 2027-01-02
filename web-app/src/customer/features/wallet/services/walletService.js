import { HISTORY_LIMIT } from '../models/activity';
import apiClient from '../../../../shared/services/api/apiClient';

export const getWallet = signal => apiClient.get('/wallet', { signal });
export const listWalletTransactions = () => apiClient.get('/wallet/transactions?limit=' + HISTORY_LIMIT);
export const getWalletTopup = (orderId, signal, timeout) =>
  apiClient.get('/wallet/topups/' + encodeURIComponent(orderId), { signal, timeout });
export const createWalletTopup = (payload) => apiClient.post('/wallet/topups', payload, { timeout: 15000 });

export { walletBalance } from '../models/activity';
