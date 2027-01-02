import { paymentRequest } from '../features/payments/paymentRequest';

export const getWalletBalance = async (onStatus) => {
  const wallet = await paymentRequest('/wallet', {
    sessionRequiredMessage: 'Please sign in to view your wallet.',
  });
  if (!/^\d+(?:\.\d{1,2})?$/.test(String(wallet?.balance)) || !Number.isFinite(Number(wallet.balance))) {
    throw new Error('Wallet balance unavailable.');
  }
  onStatus?.(wallet.status === 'INACTIVE');
  return Number(wallet.balance);
};
