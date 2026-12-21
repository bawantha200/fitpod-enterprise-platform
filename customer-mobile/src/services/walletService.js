import { paymentRequest } from '../features/payments/paymentRequest';

export const getWalletBalance = async () => {
  const wallet = await paymentRequest('/wallet', {
    sessionRequiredMessage: 'Please log in to view your wallet.',
  });
  return Number(wallet.balance) || 0;
};
