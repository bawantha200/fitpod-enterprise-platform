import { paymentRequest } from '../features/payments/paymentRequest';

export const getWalletBalance = async () => {
  const wallet = await paymentRequest('/wallet', {
    sessionRequiredMessage: 'Please sign in to view your wallet.',
  });
  if (!/^\d+(?:\.\d{1,2})?$/.test(String(wallet?.balance)) || !Number.isFinite(Number(wallet.balance))) {
    throw new Error('Wallet balance unavailable.');
  }
  return Number(wallet.balance);
};
