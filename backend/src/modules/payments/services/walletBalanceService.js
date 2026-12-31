'use strict';

const walletRepository = require('../repositories/walletRepository');

const CUSTOMER_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const BALANCE = /^\d+\.\d{2}$/;

const createWalletBalanceService = ({ repository = walletRepository } = {}) => {
  if (!repository || typeof repository.getBalanceDecimal !== 'function') {
    throw new TypeError('A wallet balance repository is required.');
  }

  return Object.freeze({
    async getOwnWalletBalance(verifiedCustomerUserId) {
      if (typeof verifiedCustomerUserId !== 'string' || !CUSTOMER_ID.test(verifiedCustomerUserId)) {
        throw new TypeError('A verified customer identity is required.');
      }
      const balance = await repository.getBalanceDecimal(verifiedCustomerUserId);
      if (typeof balance !== 'string' || !BALANCE.test(balance)) {
        throw new Error('Wallet balance is unavailable.');
      }
      return Object.freeze({ balance, currency: 'LKR' });
    },
  });
};

const walletBalanceService = createWalletBalanceService();

module.exports = { ...walletBalanceService, createWalletBalanceService };
